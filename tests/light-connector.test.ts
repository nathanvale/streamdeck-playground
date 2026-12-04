import { expect, test } from "bun:test";
import { brightnessStep } from "../plugin/brands.ts";
import type { BrightnessStep } from "../plugin/brands.ts";
import { DialEngine } from "../plugin/dial-engine.ts";
import type {
  ConnectorResult,
  DeckActionCopy,
  DialEngineLog,
  TurnResult,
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
import {
  mustActionId,
  mustClicks,
  mustMilliseconds,
  mustPercent,
} from "./support/light-harness.ts";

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

test("turnLight clamps at 100 percent and turns off below the lowest on-level of 1 percent", () => {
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

  expect(
    turnLight(
      { roomName: "Study", power: "on", brightness: mustPercent(6) },
      mustClicks(-1),
      defaultBrightnessStep,
    ),
  ).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "on", brightness: mustPercent(1) },
  });
  expect(
    turnLight(
      { roomName: "Study", power: "on", brightness: mustPercent(6) },
      mustClicks(-3),
      defaultBrightnessStep,
    ),
  ).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "off" },
  });
  expect(
    turnLight(
      { roomName: "Study", power: "on", brightness: mustPercent(3) },
      mustClicks(-1),
      defaultBrightnessStep,
    ),
  ).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "off" },
  });
  expect(
    turnLight(
      { roomName: "Study", power: "on", brightness: mustPercent(1) },
      mustClicks(-1),
      defaultBrightnessStep,
    ),
  ).toEqual({
    kind: "changed",
    next: { roomName: "Study", power: "off" },
  });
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
    kind: "unchanged",
  });
});

function assertTurnedStateBounds(turned: TurnResult<LightState>): void {
  if (turned.kind !== "changed") return;
  if (turned.next.power === "on") {
    expect(turned.next.brightness.value).toBeGreaterThanOrEqual(1);
    expect(turned.next.brightness.value).toBeLessThanOrEqual(100);
    return;
  }
  expect(turned.next).toEqual({ roomName: "Study", power: "off" });
}

function turnedBrightnessLevel(
  turned: TurnResult<LightState>,
  start: number,
): number {
  if (turned.kind === "unchanged") return start;
  return turned.next.power === "on" ? turned.next.brightness.value : 0;
}

function assertMonotonicTurns(start: number, step: BrightnessStep): void {
  const state: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(start),
  };
  let previous = 0;
  for (let delta = -25; delta <= 25; delta += 1) {
    const turned = turnLight(state, mustClicks(delta), step);
    assertTurnedStateBounds(turned);
    const resultLevel = turnedBrightnessLevel(turned, start);
    expect(resultLevel).toBeGreaterThanOrEqual(0);
    expect(resultLevel).toBeLessThanOrEqual(100);
    expect(resultLevel).toBeGreaterThanOrEqual(previous);
    previous = resultLevel;
  }
}

test("property: counter-clockwise Turn gives at least 1 percent on or exact off, never 0 percent on, and Turn is monotonic", () => {
  for (const stepValue of [1, 5, 10]) {
    const step = brightnessStep(stepValue);
    if (!step.ok) throw new Error("invalid step");
    for (let start = 1; start <= 100; start += 9) {
      assertMonotonicTurns(start, step.value);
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

test("check 8: Turn below 1 percent sends off and shows Off, Dial press toggles off and plain on with read-back, Strip tap and Long touch send nothing", async () => {
  let device: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(6),
  };
  const sent: LightState[] = [];
  const cards: LightCard[] = [];
  let waitResolve: (() => void) | undefined;
  let waitLevel = "";
  const waitForLevel = (level: string): Promise<void> => {
    if (cards.at(-1)?.level === level) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waitLevel = level;
      waitResolve = resolve;
    });
  };
  const engine = new DialEngine(
    { log: () => {}, schedule: () => () => {} },
    lightConnector({
      read: () => Promise.resolve({ ok: true, data: device }),
      set: (target) => {
        sent.push(target);
        if (target.power === "off") {
          device = { roomName: "Study", power: "off" };
          return Promise.resolve({ ok: true, data: device });
        }
        device = {
          roomName: "Study",
          power: "on",
          brightness: mustPercent(65),
        };
        return Promise.resolve({ ok: true, data: device });
      },
      log: () => {},
      sendQuietPeriod: mustMilliseconds(0),
      sendInterval: mustMilliseconds(0),
    }),
  );
  const id = mustActionId("dial-press-8");
  await engine.appear({
    id,
    setFeedbackLayout: () => Promise.resolve(),
    setFeedback: (card) => {
      cards.push(card);
      if (card.level === waitLevel && waitResolve) {
        const done = waitResolve;
        waitResolve = undefined;
        done();
      }
      return Promise.resolve();
    },
    saveRemembered: () => Promise.resolve(),
  });

  await engine.turn(id, mustClicks(-3));
  await waitForLevel("Off");
  expect(sent).toEqual([{ roomName: "Study", power: "off" }]);
  expect(cards.at(-1)).toEqual({
    room: "Study",
    level: "Off",
    bar: 0,
    status: "",
  });

  await engine.dialPress(id);
  await waitForLevel("65%");
  expect(sent).toEqual([
    { roomName: "Study", power: "off" },
    { roomName: "Study", power: "restoring" },
  ]);
  expect(cards.at(-1)).toEqual({
    room: "Study",
    level: "65%",
    bar: 65,
    status: "",
  });

  await engine.dialPress(id);
  await waitForLevel("Off");
  expect(sent).toEqual([
    { roomName: "Study", power: "off" },
    { roomName: "Study", power: "restoring" },
    { roomName: "Study", power: "off" },
  ]);

  await engine.stripTap(id, "short");
  await engine.stripTap(id, "long");
  expect(sent).toHaveLength(3);
  engine.disappear(id);
});

test("check 8: three separate counter-clockwise Clicks from 6 percent end off with one off request and no on request", async () => {
  let device: LightState = {
    roomName: "Study",
    power: "on",
    brightness: mustPercent(6),
  };
  const sent: LightState[] = [];
  const cards: LightCard[] = [];
  const timers: Array<{
    readonly dueAt: number;
    readonly callback: () => Promise<void>;
    active: boolean;
  }> = [];
  let now = 0;
  const engine = new DialEngine(
    {
      log: () => {},
      schedule: (callback, delay) => {
        const entry = { dueAt: now + delay, callback, active: true };
        timers.push(entry);
        return () => {
          entry.active = false;
        };
      },
    },
    lightConnector({
      read: () => Promise.resolve({ ok: true, data: device }),
      set: (target) => {
        sent.push(target);
        device = target;
        return Promise.resolve({ ok: true, data: device });
      },
      log: () => {},
    }),
  );
  const id = mustActionId("dial-three-down");
  await engine.appear({
    id,
    setFeedbackLayout: () => Promise.resolve(),
    setFeedback: (card) => {
      cards.push(card);
      return Promise.resolve();
    },
    saveRemembered: () => Promise.resolve(),
  });

  await engine.turn(id, mustClicks(-1));
  await engine.turn(id, mustClicks(-1));
  await engine.turn(id, mustClicks(-1));

  now = 300;
  for (const timer of [...timers]) {
    if (timer.active && timer.dueAt <= now) {
      timer.active = false;
      await timer.callback();
    }
  }

  expect(sent).toEqual([{ roomName: "Study", power: "off" }]);
  expect(cards.at(-1)).toEqual({
    room: "Study",
    level: "Off",
    bar: 0,
    status: "",
  });
  engine.disappear(id);
});
