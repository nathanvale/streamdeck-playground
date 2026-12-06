import { expect, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  actionId,
  clicks,
  deckCore,
  deviceId,
  layoutKey,
  milliseconds,
  plug,
  valueOrThrow,
} from "deck-kit";
import type { OpenOutcome } from "deck-kit";
import { fakeClock, fakeSurface } from "deck-kit/testing";
import { acConnector } from "../../plugin/connectors/ac.ts";
import type { AcStateLog } from "../../plugin/connectors/ac.ts";
import type { CliRun } from "../../plugin/connectors/cli-run.ts";
import { bunCliRun } from "../../plugin/connectors/cli-run.ts";
import type { CliOutcome } from "../../plugin/connectors/kernel-envelope.ts";
import { acDial, acDialId } from "../../plugin/recipes/ac-dial.ts";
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

async function flushMicrotasks(): Promise<void> {
  for (let step = 0; step < 24; step += 1) await Promise.resolve();
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

test("acConnector reads via ac read with deadline and maps refusal causes", async () => {
  const calls: Array<ReadonlyArray<string>> = [];
  const run: CliRun = (args) => {
    calls.push(args);
    if (calls.length === 1) {
      return Promise.resolve({
        kind: "exited",
        stdout: envelope(
          "streamdeck-playground.ac-read",
          "SUCCESS_UNCHANGED",
          "success",
          "unchanged",
          {
            roomName: "Study",
            mode: "cool",
            targetTemperature: 22,
            maxTemperature: 30,
            temperatureStep: 0.5,
          },
        ),
      });
    }
    return Promise.resolve({
      kind: "exited",
      stdout: envelope(
        "streamdeck-playground.ac-read",
        "DOMAIN_AC_ENTITY_MISSING",
        "refused",
        "unchanged",
        null,
      ),
    });
  };
  const connector = acConnector(run);

  expect(await connector.read.fetch()).toEqual({
    ok: true,
    data: {
      roomName: "Study",
      mode: "cool",
      targetTemperature: 22,
      maxTemperature: 30,
      temperatureStep: 0.5,
    },
  });
  const refused = await connector.read.fetch();
  expect(refused.ok).toBe(false);
  expect(refused.ok ? undefined : refused.kind).toBe("setting");
  expect(calls[0]).toEqual(["ac", "read", "--json", "--deadline-ms", "4000"]);
});

test("acConnector sends mode cool, mode off and target temperature with deadline", async () => {
  const calls: Array<ReadonlyArray<string>> = [];
  const run: CliRun = (args) => {
    calls.push(args);
    const data = args.includes("off")
      ? {
          roomName: "Study",
          mode: "off",
          maxTemperature: 30,
          temperatureStep: 1,
        }
      : {
          roomName: "Study",
          mode: "cool",
          targetTemperature: 21,
          maxTemperature: 30,
          temperatureStep: 1,
        };
    return Promise.resolve({
      kind: "exited",
      stdout: envelope(
        "streamdeck-playground.ac-set",
        "SUCCESS_COMPLETED",
        "success",
        "completed",
        data,
      ),
    });
  };
  const connector = acConnector(run);
  if (connector.write.kind !== "sends")
    throw new Error("acConnector must be writable");

  expect(
    await connector.write.send({
      roomName: "Study",
      mode: "cool",
      targetTemperature: 21,
      maxTemperature: 30,
      temperatureStep: 1,
    }),
  ).toEqual({
    kind: "landed",
    state: {
      roomName: "Study",
      mode: "cool",
      targetTemperature: 21,
      maxTemperature: 30,
      temperatureStep: 1,
    },
  });
  expect(
    await connector.write.send({
      roomName: "Study",
      mode: "off",
      maxTemperature: 30,
      temperatureStep: 1,
    }),
  ).toEqual({
    kind: "landed",
    state: {
      roomName: "Study",
      mode: "off",
      maxTemperature: 30,
      temperatureStep: 1,
    },
  });
  expect(
    await connector.write.send({
      roomName: "Study",
      mode: "starting",
      maxTemperature: 30,
      temperatureStep: 1,
    }),
  ).toEqual({
    kind: "landed",
    state: {
      roomName: "Study",
      mode: "cool",
      targetTemperature: 21,
      maxTemperature: 30,
      temperatureStep: 1,
    },
  });
  expect(calls).toEqual([
    ["ac", "set", "--temperature", "21", "--json", "--deadline-ms", "4000"],
    ["ac", "set", "--mode", "off", "--json", "--deadline-ms", "4000"],
    ["ac", "set", "--mode", "cool", "--json", "--deadline-ms", "4000"],
  ]);
});

test("acConnector maps a missing airConditioner from the real CLI to setting with a recorded trace", async () => {
  const folder = testFolder("ac-connector-missing-entity-");
  try {
    writeLightSetting(folder, {
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    });
    const connector = acConnector(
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
    expect(read.ok ? undefined : read.kind).toBe("setting");
    expect(read.ok ? undefined : read.trace.kind).toBe("recorded");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("acConnector logs mode and targetTemperature without roomName on reads and landed sends", async () => {
  const responses = [
    envelope(
      "streamdeck-playground.ac-read",
      "SUCCESS_UNCHANGED",
      "success",
      "unchanged",
      {
        roomName: "Study",
        mode: "cool",
        targetTemperature: 22,
        maxTemperature: 30,
        temperatureStep: 1,
      },
    ),
    envelope(
      "streamdeck-playground.ac-set",
      "SUCCESS_COMPLETED",
      "success",
      "completed",
      {
        roomName: "Study",
        mode: "off",
        maxTemperature: 30,
        temperatureStep: 1,
      },
    ),
  ];
  const logged: Array<AcStateLog> = [];
  const connector = acConnector(
    () => Promise.resolve({ kind: "exited", stdout: responses.shift() ?? "" }),
    (entry) => {
      logged.push(entry);
    },
  );
  if (connector.write.kind !== "sends")
    throw new Error("acConnector must be writable");

  await connector.read.fetch();
  await connector.write.send({
    roomName: "Study",
    mode: "off",
    maxTemperature: 30,
    temperatureStep: 1,
  });

  expect(logged).toEqual([
    { mode: "cool", targetTemperature: 22 },
    { mode: "off" },
  ]);
  expect(JSON.stringify(logged)).not.toContain("Study");
});

test("C7 send queue on acConnector: shown target before send lands, combined Clicks, warning on asking copy only, unknown outcome reads again", async () => {
  const clock = fakeClock();
  const surface = fakeSurface();
  const pendingSends: Array<ReturnType<typeof deferred<CliOutcome>>> = [];
  const sentArgs: Array<ReadonlyArray<string>> = [];
  let readCount = 0;

  const run: CliRun = (args) => {
    if (args[1] === "read") {
      readCount += 1;
      return Promise.resolve({
        kind: "exited",
        stdout: envelope(
          "streamdeck-playground.ac-read",
          "SUCCESS_UNCHANGED",
          "success",
          "unchanged",
          {
            roomName: "Study",
            mode: "cool",
            targetTemperature: 22,
            maxTemperature: 30,
            temperatureStep: 1,
          },
        ),
      });
    }
    sentArgs.push(args);
    const next = deferred<CliOutcome>();
    pendingSends.push(next);
    return next.promise;
  };

  const connector = acConnector(run);
  const opened: OpenOutcome = { kind: "opened" };
  const core = deckCore(
    {
      surface: surface.surface,
      open: () => Promise.resolve(opened),
      log: () => {},
      now: clock.now,
      schedule: clock.schedule,
    },
    { holdAfter: valueOrThrow(milliseconds(500)), staleAfterFailures: 2 },
    [plug(acDialId, connector, acDial)],
  );

  const levelKey = valueOrThrow(layoutKey("level"));
  const lastLevel = (copy: typeof first) => {
    const drawn = surface.strips.filter((item) => item.copy === copy);
    return drawn[drawn.length - 1]?.card.values.get(levelKey);
  };
  const deck = valueOrThrow(deviceId("deck-1"));
  const first = valueOrThrow(actionId("ac-copy-1"));
  const second = valueOrThrow(actionId("ac-copy-2"));
  await core.appear({ id: first, control: acDialId, device: deck, saved: {} });
  await core.appear({ id: second, control: acDialId, device: deck, saved: {} });
  expect(readCount).toBe(1);

  await core.input(first, {
    kind: "turn",
    clicks: valueOrThrow(clicks(1)),
    dial: "released",
  });
  expect(lastLevel(first)).toBe("23°C");
  expect(sentArgs).toHaveLength(1);

  await core.input(first, {
    kind: "turn",
    clicks: valueOrThrow(clicks(1)),
    dial: "released",
  });
  await core.input(first, {
    kind: "turn",
    clicks: valueOrThrow(clicks(2)),
    dial: "released",
  });
  expect(lastLevel(first)).toBe("26°C");
  expect(sentArgs).toHaveLength(1);

  pendingSends.shift()?.resolve({
    kind: "exited",
    stdout: envelope(
      "streamdeck-playground.ac-set",
      "SUCCESS_COMPLETED",
      "success",
      "completed",
      {
        roomName: "Study",
        mode: "cool",
        targetTemperature: 23,
        maxTemperature: 30,
        temperatureStep: 1,
      },
    ),
  });
  await flushMicrotasks();
  expect(sentArgs).toHaveLength(2);
  expect(sentArgs[1]).toEqual([
    "ac",
    "set",
    "--temperature",
    "26",
    "--json",
    "--deadline-ms",
    "4000",
  ]);

  pendingSends.shift()?.resolve({
    kind: "exited",
    stdout: envelope(
      "streamdeck-playground.ac-set",
      "DOMAIN_AC_REFUSED",
      "refused",
      "unchanged",
      null,
    ),
  });
  await flushMicrotasks();
  expect(surface.signals).toEqual([{ copy: first, signal: "warning" }]);
  expect(lastLevel(first)).toBe("23°C");

  await core.input(second, {
    kind: "turn",
    clicks: valueOrThrow(clicks(-1)),
    dial: "released",
  });
  pendingSends.shift()?.resolve({
    kind: "exited",
    stdout: envelope(
      "streamdeck-playground.ac-set",
      "DOMAIN_AC_SET_UNCONFIRMED",
      "failed",
      "unknown",
      null,
    ),
  });
  await flushMicrotasks();
  expect(readCount).toBe(2);
  expect(lastLevel(second)).toBe("22°C");

  core.stop();
});
