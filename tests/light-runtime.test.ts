import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import { DialEngine } from "../plugin/dial-engine.ts";
import type { DialEngineLog } from "../plugin/dial-engine.ts";
import { lightConnector } from "../plugin/light-connector.ts";
import type { LightLog } from "../plugin/light-connector.ts";
import { lightCliRunner } from "../plugin/light-runtime.ts";
import { writeLightSetting } from "./support/fake-home-assistant.ts";
import { mustActionId, mustPercent } from "./support/light-harness.ts";
import { testFolder } from "./support/test-folder.ts";

const executeFile = promisify(execFile);
const cliEntryPath = join(import.meta.dir, "../src/cli.ts");

test("lightCliRunner runs the CLI by absolute path and maps refusal causes to ConnectorErrorKind", async () => {
  const calls: Array<{ command: string; args: string[] }> = [];
  const runner = lightCliRunner(
    "/example/bin/bun",
    "/example/src/cli.ts",
    (command, args) => {
      calls.push({ command, args });
      if (args.includes("read")) {
        return Promise.resolve({
          stdout: JSON.stringify({
            result: {
              commandIdentity: "streamdeck-playground.light-read",
              causeCode: "SUCCESS_UNCHANGED",
              data: { roomName: "Study", power: "on", brightnessPercent: 45 },
            },
          }),
        });
      }
      return Promise.resolve({
        stdout: JSON.stringify({
          result: {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
            data: null,
          },
        }),
      });
    },
  );

  const read = await runner.read();
  expect(read).toEqual({
    ok: true,
    data: { roomName: "Study", power: "on", brightness: mustPercent(45) },
  });

  const set = await runner.set({
    roomName: "Study",
    power: "on",
    brightness: mustPercent(55),
  });
  expect(set).toEqual({ ok: false, kind: "token" });
  expect(calls).toEqual([
    {
      command: "/example/bin/bun",
      args: ["run", "/example/src/cli.ts", "light", "read", "--json"],
    },
    {
      command: "/example/bin/bun",
      args: [
        "run",
        "/example/src/cli.ts",
        "light",
        "set",
        "--brightness",
        "55",
        "--json",
      ],
    },
  ]);
});

test("lightCliRunner reads a completed light set as success", async () => {
  const runner = lightCliRunner("/example/bin/bun", "/example/src/cli.ts", () =>
    Promise.resolve({
      stdout: JSON.stringify({
        result: {
          commandIdentity: "streamdeck-playground.light-set",
          causeCode: "SUCCESS_COMPLETED",
          data: { roomName: "Study", power: "on", brightnessPercent: 55 },
        },
      }),
    }),
  );

  expect(
    await runner.set({
      roomName: "Study",
      power: "on",
      brightness: mustPercent(55),
    }),
  ).toEqual({
    ok: true,
    data: { roomName: "Study", power: "on", brightness: mustPercent(55) },
  });
});

test.each([
  ["DOMAIN_LIGHT_SET_UNCONFIRMED"],
  ["DOMAIN_LIGHT_SET_HELD"],
  ["DOMAIN_LIGHT_SET_UNRESOLVED"],
  ["DOMAIN_LIGHT_SET_UNAVAILABLE"],
])(
  "lightCliRunner reads a light set that ended %s as a failure to reach Home Assistant",
  async (causeCode) => {
    const runner = lightCliRunner(
      "/example/bin/bun",
      "/example/src/cli.ts",
      () =>
        Promise.resolve({
          stdout: JSON.stringify({
            result: {
              commandIdentity: "streamdeck-playground.light-set",
              causeCode,
              data: null,
            },
          }),
        }),
    );

    expect(
      await runner.set({
        roomName: "Study",
        power: "on",
        brightness: mustPercent(55),
      }),
    ).toEqual({ ok: false, kind: "unreachable" });
  },
);

test("lightCliRunner maps a missing or invalid tokenReference from the real CLI to token and DialEngine logs errorKind token", async () => {
  const folder = testFolder("light-runner-token-");
  try {
    writeLightSetting(folder, {
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    });
    const runner = lightCliRunner(
      process.execPath,
      cliEntryPath,
      (command, args, options) =>
        executeFile(command, args, {
          ...options,
          env: {
            PATH: process.env.PATH ?? "",
            XDG_CONFIG_HOME: folder,
          },
        }),
    );

    expect(await runner.read()).toEqual({ ok: false, kind: "token" });

    const logs: Array<DialEngineLog | LightLog> = [];
    const engine = new DialEngine(
      {
        log: (event) => logs.push(event),
        schedule: () => () => {},
      },
      lightConnector({
        read: runner.read,
        set: runner.set,
        log: (event) => logs.push(event),
      }),
    );
    const id = mustActionId("dial-token-missing");
    await engine.appear({
      id,
      setFeedbackLayout: () => Promise.resolve(),
      setFeedback: () => Promise.resolve(),
      saveRemembered: () => Promise.resolve(),
    });
    expect(logs).toContainEqual({ errorKind: "token" });
    engine.disappear(id);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("check 8: lightCliRunner sends --power off for off and --power on with no --brightness for plain on", async () => {
  const calls: Array<{ command: string; args: string[] }> = [];
  const runner = lightCliRunner(
    "/example/bin/bun",
    "/example/src/cli.ts",
    (command, args) => {
      calls.push({ command, args });
      const data = args.includes("off")
        ? { roomName: "Study", power: "off" }
        : { roomName: "Study", power: "on", brightnessPercent: 65 };
      return Promise.resolve({
        stdout: JSON.stringify({
          result: {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "SUCCESS_COMPLETED",
            data,
          },
        }),
      });
    },
  );

  expect(await runner.set({ roomName: "Study", power: "off" })).toEqual({
    ok: true,
    data: { roomName: "Study", power: "off" },
  });
  expect(await runner.set({ roomName: "Study", power: "restoring" })).toEqual({
    ok: true,
    data: { roomName: "Study", power: "on", brightness: mustPercent(65) },
  });
  expect(calls).toEqual([
    {
      command: "/example/bin/bun",
      args: [
        "run",
        "/example/src/cli.ts",
        "light",
        "set",
        "--power",
        "off",
        "--json",
      ],
    },
    {
      command: "/example/bin/bun",
      args: [
        "run",
        "/example/src/cli.ts",
        "light",
        "set",
        "--power",
        "on",
        "--json",
      ],
    },
  ]);
});
