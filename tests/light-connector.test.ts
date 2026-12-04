import { expect, test } from "bun:test";
import { execFile } from "node:child_process";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { promisify } from "node:util";
import {
  actionId,
  brightnessStep,
  clicks,
  milliseconds,
} from "../plugin/brands.ts";
import type { ActionId, Clicks, Milliseconds } from "../plugin/brands.ts";
import { DialEngine } from "../plugin/dial-engine.ts";
import type {
  ConnectorResult,
  DeckActionCopy,
  DialEngineLog,
} from "../plugin/dial-engine.ts";
import { lightCard } from "../plugin/light-card.ts";
import type { LightCard } from "../plugin/light-card.ts";
import {
  defaultBrightnessStep,
  defaultSendInterval,
  defaultSendQuietPeriod,
  lightConnector,
  turnLight,
} from "../plugin/light-connector.ts";
import type { LightLog, LightState } from "../plugin/light-connector.ts";
import { lightCliRunner } from "../plugin/light-runtime.ts";
import { brightnessPercent } from "../src/light-brands.ts";
import type { BrightnessPercent } from "../src/light-brands.ts";
import { writeLightSetting } from "./support/fake-home-assistant.ts";
import { testFolder } from "./support/test-folder.ts";

const executeFile = promisify(execFile);
const cliEntryPath = join(import.meta.dir, "../src/cli.ts");

function mustActionId(value: string): ActionId {
  const result = actionId(value);
  if (!result.ok) throw new Error(`invalid actionId: ${value}`);
  return result.value;
}

function mustClicks(value: number): Clicks {
  const result = clicks(value);
  if (!result.ok) throw new Error(`invalid clicks: ${String(value)}`);
  return result.value;
}

function mustPercent(value: number): BrightnessPercent {
  const result = brightnessPercent(value);
  if (!result.ok) throw new Error(`invalid brightness: ${String(value)}`);
  return result.value;
}

test("turnLight steps up and down by the Brightness step of 5 percent", () => {
  const state: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(40),
  };
  expect(turnLight(state, mustClicks(1), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(45) },
  });
  expect(turnLight(state, mustClicks(-1), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(35) },
  });
});

test("turnLight clamps at 100 percent and at the lowest on-level of 1 percent instead of wrapping", () => {
  const bright: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(98),
  };
  expect(turnLight(bright, mustClicks(1), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(100) },
  });
  expect(
    turnLight(
      { roomName: "Study", power: "on", brightness: mustPercent(100) },
      mustClicks(1),
      defaultBrightnessStep,
    ),
  ).toEqual({ kind: "unchanged" });

  const dim: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(3),
  };
  expect(turnLight(dim, mustClicks(-1), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(1) },
  });
  expect(
    turnLight(
      { roomName: "Study", power: "on", brightness: mustPercent(1) },
      mustClicks(-1),
      defaultBrightnessStep,
    ),
  ).toEqual({ kind: "unchanged" });
});

test("turnLight scales proportionally for a multi-Click Turn and starts from the lowest on-level when off", () => {
  const mid: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(20),
  };
  expect(turnLight(mid, mustClicks(6), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(50) },
  });

  const off: LightState = { roomName: "Study", power: "off" };
  expect(turnLight(off, mustClicks(1), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(1) },
  });
  expect(turnLight(off, mustClicks(3), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(11) },
  });
  expect(turnLight(off, mustClicks(-2), defaultBrightnessStep)).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(1) },
  });
});

test("property: turnLight always stays within 1..100, never wraps, and is monotonic in Clicks", () => {
  const step = brightnessStep(5);
  if (!step.ok) throw new Error("invalid step");

  for (let start = 1; start <= 100; start += 9) {
    const state: LightState = {
      roomName: "Study",
      power: "on",
      brightness: mustPercent(start),
    };
    let previous = 1;
    for (let delta = -25; delta <= 25; delta += 1) {
      const turned = turnLight(state, mustClicks(delta), step.value);
      const resultLevel =
        turned.kind === "changed"
          ? turned.next.power === "on"
            ? turned.next.brightness.value
            : 0
          : start;
      expect(resultLevel).toBeGreaterThanOrEqual(1);
      expect(resultLevel).toBeLessThanOrEqual(100);
      expect(resultLevel).toBeGreaterThanOrEqual(previous);
      previous = resultLevel;
    }
  }
});

test("lightCard shows room name, number and bar when on, Off when off, and Offline when stale", () => {
  expect(
    lightCard(
      {
        kind: "read",
        state: {
          roomName: "Study",
          power: "on",
          brightness: mustPercent(65),
        },
      },
      "fresh",
    ),
  ).toEqual({
    room: "Study",
    level: "65%",
    bar: 65,
    status: "",
  });

  expect(
    lightCard(
      { kind: "read", state: { roomName: "Study", power: "off" } },
      "fresh",
    ),
  ).toEqual({
    room: "Study",
    level: "Off",
    bar: 0,
    status: "",
  });

  expect(
    lightCard(
      {
        kind: "read",
        state: {
          roomName: "Study",
          power: "on",
          brightness: mustPercent(65),
        },
      },
      "stale",
    ),
  ).toEqual({
    room: "Study",
    level: "65%",
    bar: 65,
    status: "Offline",
  });
});

test("lightConnector on DialEngine shows Stale card after two failed reads and remembers nothing", async () => {
  let readResult: ConnectorResult<LightState> = {
    ok: true,
    data: { roomName: "Study", power: "on", brightness: mustPercent(50) },
  };
  const logs: Array<DialEngineLog | LightLog> = [];
  const scheduled = new Set<() => Promise<void>>();
  const sent: LightState[] = [];
  const engine = new DialEngine(
    {
      log: (event) => logs.push(event),
      schedule: (callback) => {
        scheduled.add(callback);
        return () => {
          scheduled.delete(callback);
        };
      },
    },
    lightConnector({
      read: () => Promise.resolve(readResult),
      set: (target) => {
        sent.push(target);
        return Promise.resolve({ ok: true, data: target });
      },
      log: (event) => logs.push(event),
    }),
  );

  const cards: LightCard[] = [];
  const saved: string[] = [];
  const id = mustActionId("dial-2");
  const action: DeckActionCopy<LightCard> = {
    id,
    setFeedbackLayout: () => Promise.resolve(),
    setFeedback: (card) => {
      cards.push(card);
      return Promise.resolve();
    },
    saveRemembered: (value) => {
      saved.push(value);
      return Promise.resolve();
    },
  };

  await engine.appear(action);
  expect(cards.at(-1)).toEqual({
    room: "Study",
    level: "50%",
    bar: 50,
    status: "",
  });
  expect(saved).toEqual([]);

  readResult = { ok: false, kind: "unreachable" };
  for (const cb of [...scheduled]) {
    scheduled.clear();
    await cb();
  }
  expect(cards.at(-1)?.status).toBe("");
  for (const cb of [...scheduled]) {
    scheduled.clear();
    await cb();
  }
  expect(cards.at(-1)).toEqual({
    room: "Study",
    level: "50%",
    bar: 50,
    status: "Offline",
  });
  engine.disappear(id);
});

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

function mustMilliseconds(value: number): Milliseconds {
  const result = milliseconds(value);
  if (!result.ok) throw new Error(`invalid milliseconds: ${String(value)}`);
  return result.value;
}

test("lightConnector passes its 300 ms sendQuietPeriod and sendInterval to DialEngine and allows overrides", () => {
  expect(defaultSendQuietPeriod).toBe(mustMilliseconds(300));
  expect(defaultSendInterval).toBe(mustMilliseconds(300));
  const defaultConnector = lightConnector({
    read: () =>
      Promise.resolve({ ok: true, data: { roomName: "Study", power: "off" } }),
    set: (target) => Promise.resolve({ ok: true, data: target }),
    log: () => {},
  });
  expect(defaultConnector.sendGathering).toEqual({
    sendQuietPeriod: mustMilliseconds(300),
    sendInterval: mustMilliseconds(300),
  });
  const customConnector = lightConnector({
    read: () =>
      Promise.resolve({ ok: true, data: { roomName: "Study", power: "off" } }),
    set: (target) => Promise.resolve({ ok: true, data: target }),
    log: () => {},
    sendQuietPeriod: mustMilliseconds(200),
    sendInterval: mustMilliseconds(450),
  });
  expect(customConnector.sendGathering).toEqual({
    sendQuietPeriod: mustMilliseconds(200),
    sendInterval: mustMilliseconds(450),
  });
});
