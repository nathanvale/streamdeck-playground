import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import type { CliRun } from "../../plugin/connectors/cli-run.ts";
import { bunCliRun } from "../../plugin/connectors/cli-run.ts";
import { lightConnector } from "../../plugin/connectors/light.ts";
import type { LightStateLog } from "../../plugin/connectors/light.ts";
import { writeLightSetting } from "../support/fake-home-assistant.ts";
import { testFolder } from "../support/test-folder.ts";

const cliEntryPath = join(import.meta.dir, "../../src/cli.ts");

function envelope(
  commandIdentity: string,
  causeCode: string,
  outcome: string,
  transactionState: string,
  data: unknown,
): string {
  return JSON.stringify({
    result: {
      commandIdentity,
      causeCode,
      outcome,
      transactionState,
      data,
    },
  });
}

test("lightConnector reads via light read with deadline and maps refusal causes", async () => {
  const calls: Array<ReadonlyArray<string>> = [];
  const run: CliRun = (args) => {
    calls.push(args);
    if (calls.length === 1) {
      return Promise.resolve({
        kind: "exited",
        stdout: envelope(
          "streamdeck-playground.light-read",
          "SUCCESS_UNCHANGED",
          "success",
          "unchanged",
          { roomName: "Study", power: "on", brightnessPercent: 45 },
        ),
      });
    }
    return Promise.resolve({
      kind: "exited",
      stdout: envelope(
        "streamdeck-playground.light-read",
        "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
        "refused",
        "unchanged",
        null,
      ),
    });
  };
  const connector = lightConnector(run);

  expect(await connector.read.fetch()).toEqual({
    ok: true,
    data: { roomName: "Study", power: "on", brightness: 45 },
  });
  const refused = await connector.read.fetch();
  expect(refused.ok).toBe(false);
  expect(refused.ok ? undefined : refused.kind).toBe("token");
  expect(calls[0]).toEqual([
    "light",
    "read",
    "--json",
    "--deadline-ms",
    "4000",
  ]);
});

test("lightConnector sends brightness, power off and plain power on with deadline", async () => {
  const calls: Array<ReadonlyArray<string>> = [];
  const run: CliRun = (args) => {
    calls.push(args);
    const data = args.includes("off")
      ? { roomName: "Study", power: "off" }
      : { roomName: "Study", power: "on", brightnessPercent: 55 };
    return Promise.resolve({
      kind: "exited",
      stdout: envelope(
        "streamdeck-playground.light-set",
        "SUCCESS_COMPLETED",
        "success",
        "completed",
        data,
      ),
    });
  };
  const connector = lightConnector(run);
  if (connector.write.kind !== "sends")
    throw new Error("lightConnector must be writable");

  expect(
    await connector.write.send({
      roomName: "Study",
      power: "on",
      brightness: 55,
    }),
  ).toEqual({
    kind: "landed",
    state: { roomName: "Study", power: "on", brightness: 55 },
  });
  expect(
    await connector.write.send({ roomName: "Study", power: "off" }),
  ).toEqual({
    kind: "landed",
    state: { roomName: "Study", power: "off" },
  });
  expect(
    await connector.write.send({ roomName: "Study", power: "restoring" }),
  ).toEqual({
    kind: "landed",
    state: { roomName: "Study", power: "on", brightness: 55 },
  });
  expect(calls).toEqual([
    ["light", "set", "--brightness", "55", "--json", "--deadline-ms", "4000"],
    ["light", "set", "--power", "off", "--json", "--deadline-ms", "4000"],
    ["light", "set", "--power", "on", "--json", "--deadline-ms", "4000"],
  ]);
});

test("lightConnector maps send outcomes by transactionState", async () => {
  const responses = [
    envelope(
      "streamdeck-playground.light-set",
      "DOMAIN_LIGHT_SET_HELD",
      "refused",
      "unchanged",
      null,
    ),
    envelope(
      "streamdeck-playground.light-set",
      "DOMAIN_LIGHT_SET_UNCONFIRMED",
      "failed",
      "unknown",
      null,
    ),
  ];
  const connector = lightConnector(() =>
    Promise.resolve({ kind: "exited", stdout: responses.shift() ?? "" }),
  );
  if (connector.write.kind !== "sends")
    throw new Error("lightConnector must be writable");

  const held = await connector.write.send({
    roomName: "Study",
    power: "on",
    brightness: 55,
  });
  expect(held.kind).toBe("refused");
  expect(held.kind === "refused" ? held.failureKind : undefined).toBe(
    "unreachable",
  );

  const unconfirmed = await connector.write.send({
    roomName: "Study",
    power: "on",
    brightness: 55,
  });
  expect(unconfirmed.kind).toBe("unknown");
});

test("lightConnector maps a missing tokenReference from the real CLI to token with a recorded trace", async () => {
  const folder = testFolder("light-connector-token-");
  try {
    writeLightSetting(folder, {
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    });
    const connector = lightConnector(
      bunCliRun(process.execPath, cliEntryPath, {
        env: {
          PATH: process.env.PATH ?? "",
          XDG_CONFIG_HOME: folder,
          XDG_STATE_HOME: folder,
        },
      }),
    );

    const read = await connector.read.fetch();
    expect(read.ok).toBe(false);
    expect(read.ok ? undefined : read.kind).toBe("token");
    expect(read.ok ? undefined : read.trace.kind).toBe("recorded");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("lightConnector logs power and level only on reads and landed sends", async () => {
  const responses = [
    envelope(
      "streamdeck-playground.light-read",
      "SUCCESS_UNCHANGED",
      "success",
      "unchanged",
      { roomName: "Study", power: "on", brightnessPercent: 45 },
    ),
    envelope(
      "streamdeck-playground.light-read",
      "SUCCESS_UNCHANGED",
      "success",
      "unchanged",
      { roomName: "Study", power: "off" },
    ),
    envelope(
      "streamdeck-playground.light-set",
      "SUCCESS_COMPLETED",
      "success",
      "completed",
      { roomName: "Study", power: "on", brightnessPercent: 55 },
    ),
    envelope(
      "streamdeck-playground.light-set",
      "DOMAIN_LIGHT_SET_HELD",
      "refused",
      "unchanged",
      null,
    ),
  ];
  const logged: Array<LightStateLog> = [];
  const connector = lightConnector(
    () => Promise.resolve({ kind: "exited", stdout: responses.shift() ?? "" }),
    (entry) => {
      logged.push(entry);
    },
  );
  if (connector.write.kind !== "sends")
    throw new Error("lightConnector must be writable");

  await connector.read.fetch();
  await connector.read.fetch();
  await connector.write.send({
    roomName: "Study",
    power: "on",
    brightness: 55,
  });
  await connector.write.send({ roomName: "Study", power: "off" });

  expect(logged).toEqual([
    { power: "on", brightness: 45 },
    { power: "off" },
    { power: "on", brightness: 55 },
  ]);
  expect(JSON.stringify(logged)).not.toContain("Study");
});
