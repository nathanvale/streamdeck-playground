import { expect, test } from "bun:test";
import {
  actionId,
  causeCode,
  clicks,
  controlId,
  deviceId,
  layoutKey,
  layoutPath,
  milliseconds,
  stripCoordinate,
  valueOrThrow,
} from "../contract/brands.ts";
import type { ActionId, ControlId, StripCard } from "../index.ts";
import { deckCore, plug } from "../index.ts";
import type {
  CallTrace,
  DeckCopy,
  DeckLog,
  DialRecipe,
  NoView,
} from "../index.ts";
import { fakeClock, fakeConnector, fakeSurface } from "../testing/index.ts";
import { seeded } from "./support/random.ts";
import { settle } from "./support/rig.ts";

type Level = { readonly level: number; readonly label: string };

const dialId: ControlId = valueOrThrow(controlId("test.level-dial"));
const stripLayout = valueOrThrow(layoutPath("layouts/level.json"));
const labelKey = valueOrThrow(layoutKey("label"));
const levelKey = valueOrThrow(layoutKey("level"));
const recordedTrace: CallTrace = {
  kind: "unrecorded",
  causeCode: valueOrThrow(causeCode("DOMAIN_LIGHT_REFUSED")),
  why: "unavailable",
};
const timeoutTrace: CallTrace = {
  kind: "noAnswer",
  why: "timeout",
};
const dialHints = {
  turn: "Step by 5",
  press: "Reset",
  touch: "Inspect",
  longTouch: "Hold",
};

function stripCard(label: string, level: number): StripCard {
  return {
    layout: stripLayout,
    values: new Map<typeof labelKey, string | number>([
      [labelKey, label],
      [levelKey, level],
    ]),
  };
}

function levelDial(
  options: {
    readonly onTap?: (x: number, y: number) => void;
    readonly onLongTouch?: (x: number, y: number) => void;
  } = {},
): DialRecipe<Level, NoView> {
  return {
    kind: "dial",
    view: {
      parse: () => ({ kind: "none" }),
      save: () => ({}),
      panel: { kind: "none" },
    },
    turn: (state, _view, delta) => {
      const next = Math.max(0, Math.min(100, state.level + delta * 5));
      return next === state.level
        ? { kind: "none" }
        : { kind: "send", target: { level: next, label: `v${String(next)}` } };
    },
    pressedTurn: (state, _view, delta) => {
      const next = Math.max(0, Math.min(100, state.level + delta));
      return next === state.level
        ? { kind: "none" }
        : { kind: "send", target: { level: next, label: `v${String(next)}` } };
    },
    press: () => ({ kind: "send", target: { level: 0, label: "off" } }),
    tap: (_state, _view, at) => {
      options.onTap?.(at.x, at.y);
      return { kind: "none" };
    },
    longTouch: (_state, _view, at) => {
      options.onLongTouch?.(at.x, at.y);
      return { kind: "none" };
    },
    card: (reading) => {
      if (reading.kind === "unread") return stripCard("reading", 0);
      if (reading.kind === "failing") return stripCard("offline", 0);
      const label =
        reading.freshness === "stale"
          ? `${reading.state.label}-stale`
          : reading.state.label;
      return stripCard(label, reading.state.level);
    },
    hints: dialHints,
  };
}

function dialCopy(id: string): DeckCopy {
  return {
    id: valueOrThrow(actionId(id)),
    device: valueOrThrow(deviceId("device-1")),
    control: dialId,
    saved: {},
  };
}

function dialRig(
  options: {
    readonly onTap?: (x: number, y: number) => void;
    readonly onLongTouch?: (x: number, y: number) => void;
  } = {},
) {
  const clock = fakeClock(1_000_000);
  const surface = fakeSurface();
  const connector = fakeConnector<Level>({
    id: "lights",
    every: 60000,
    sends: true,
  });
  const logs: Array<DeckLog> = [];
  const recipe = levelDial(options);
  const core = deckCore(
    {
      surface: surface.surface,
      open: () => Promise.resolve({ kind: "opened" }),
      now: clock.now,
      schedule: clock.schedule,
      log: (entry) => {
        logs.push(entry);
      },
    },
    {
      holdAfter: valueOrThrow(milliseconds(500)),
      staleAfterFailures: 2,
    },
    [plug(dialId, connector.connector, recipe)],
  );

  function shownLabel(copy: ActionId): string | number | undefined {
    const drawn = surface.strips.filter((item) => item.copy === copy).at(-1);
    return drawn?.card.values.get(labelKey);
  }

  return { core, clock, surface, connector, logs, shownLabel };
}

function turnInput(count: number, dial: "released" | "pushedIn" = "released") {
  return {
    kind: "turn" as const,
    clicks: valueOrThrow(clicks(count)),
    dial,
  };
}

test("a Turn shows its target before the send lands", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);
  expect(rigged.shownLabel(copyA.id)).toBe("v20");

  await rigged.core.input(copyA.id, turnInput(2));
  expect(rigged.shownLabel(copyA.id)).toBe("v30");
  expect(rigged.connector.sent).toEqual([{ level: 30, label: "v30" }]);
  expect(rigged.connector.waitingSends()).toBe(1);

  rigged.connector.landSend({ level: 30, label: "real30" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real30");
  rigged.core.stop();
});

test("Clicks during a send combine into the next target", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  await rigged.core.input(copyA.id, turnInput(1));
  expect(rigged.connector.sent).toEqual([{ level: 25, label: "v25" }]);

  await rigged.core.input(copyA.id, turnInput(2));
  await rigged.core.input(copyA.id, turnInput(3));
  expect(rigged.shownLabel(copyA.id)).toBe("v50");
  expect(rigged.connector.sent).toEqual([{ level: 25, label: "v25" }]);
  expect(rigged.connector.maxInFlightSends()).toBe(1);

  rigged.connector.landSend({ level: 25, label: "real25" });
  await settle();
  expect(rigged.connector.sent).toEqual([
    { level: 25, label: "v25" },
    { level: 50, label: "v50" },
  ]);
  expect(rigged.shownLabel(copyA.id)).toBe("v50");

  rigged.connector.landSend({ level: 50, label: "real50" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real50");
  expect(rigged.connector.maxInFlightSends()).toBe(1);
  rigged.core.stop();
});

test("a refused send restores the real state and flashes warning on the asking copy only", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  const copyB = dialCopy("dial-b");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);
  await rigged.core.appear(copyB);

  await rigged.core.input(copyA.id, turnInput(2));
  await rigged.core.input(copyA.id, turnInput(1));
  expect(rigged.shownLabel(copyA.id)).toBe("v35");
  expect(rigged.shownLabel(copyB.id)).toBe("v35");

  rigged.connector.refuseSend("refused", recordedTrace);
  await settle();

  expect(rigged.shownLabel(copyA.id)).toBe("v20");
  expect(rigged.shownLabel(copyB.id)).toBe("v20");
  expect(rigged.surface.signals).toEqual([
    { copy: copyA.id, signal: "warning" },
  ]);
  expect(rigged.connector.sent).toEqual([{ level: 30, label: "v30" }]);
  expect(
    rigged.logs.some(
      (entry) =>
        entry.kind === "sendRefused" &&
        entry.errorKind === "refused" &&
        entry.control === dialId,
    ),
  ).toBe(true);
  rigged.core.stop();
});

test("an unknown send outcome restores the real state and reads", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);
  expect(rigged.connector.fetches()).toBe(1);

  await rigged.core.input(copyA.id, turnInput(4));
  expect(rigged.shownLabel(copyA.id)).toBe("v40");

  rigged.connector.answer({ ok: true, data: { level: 35, label: "real35" } });
  rigged.connector.unknownSend(timeoutTrace);
  await settle();

  expect(rigged.connector.fetches()).toBe(2);
  expect(
    rigged.surface.strips.map((item) => item.card.values.get(labelKey)),
  ).toEqual(["v20", "v40", "v20", "real35"]);
  expect(
    rigged.logs.some(
      (entry) => entry.kind === "sendUnknown" && entry.control === dialId,
    ),
  ).toBe(true);
  expect(rigged.surface.signals).toEqual([]);
  rigged.core.stop();
});

test("a read during a send keeps the shown target", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  await rigged.core.input(copyA.id, turnInput(4));
  expect(rigged.shownLabel(copyA.id)).toBe("v40");

  rigged.connector.answer({ ok: true, data: { level: 10, label: "stale10" } });
  await rigged.clock.advance(60000);
  expect(rigged.shownLabel(copyA.id)).toBe("v40");

  rigged.connector.landSend({ level: 40, label: "real40" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real40");
  rigged.core.stop();
});

test("a read that started before a send landed does not overwrite the landed state", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  const polling = rigged.clock.advance(60000);
  await settle();
  expect(rigged.connector.waiting()).toBe(1);

  await rigged.core.input(copyA.id, turnInput(4));
  rigged.connector.landSend({ level: 40, label: "landed40" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("landed40");

  rigged.connector.land({ level: 20, label: "old20" });
  await polling;
  expect(rigged.shownLabel(copyA.id)).toBe("landed40");
  rigged.core.stop();
});

test("a send already in flight still sets Shared state for other copies after the asking copy disappears", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  const copyB = dialCopy("dial-b");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);
  await rigged.core.appear(copyB);

  await rigged.core.input(copyA.id, turnInput(2));
  rigged.core.disappear(copyA.id);
  const drawsBeforeLand = rigged.surface.strips.filter(
    (item) => item.copy === copyA.id,
  ).length;

  rigged.connector.landSend({ level: 30, label: "landed30" });
  await settle();

  expect(
    rigged.surface.strips.filter((item) => item.copy === copyA.id).length,
  ).toBe(drawsBeforeLand);
  expect(rigged.shownLabel(copyB.id)).toBe("landed30");
  rigged.core.stop();
});

test("a rejected send logs sendUnknown with noAnswer rejected, restores the real state and reads", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  await rigged.core.input(copyA.id, turnInput(2));
  rigged.connector.answer({ ok: true, data: { level: 20, label: "real20" } });
  rigged.connector.rejectSend();
  await settle();

  expect(rigged.connector.fetches()).toBe(2);
  expect(rigged.shownLabel(copyA.id)).toBe("real20");
  expect(rigged.logs).toContainEqual({
    kind: "sendUnknown",
    connector: rigged.connector.connector.id,
    control: dialId,
    took: valueOrThrow(milliseconds(0)),
    trace: { kind: "noAnswer", why: "rejected" },
  });
  rigged.core.stop();
});

test("a Pressed turn routes to pressedTurn and a regular Turn routes to turn", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  await rigged.core.input(copyA.id, turnInput(1, "pushedIn"));
  expect(rigged.shownLabel(copyA.id)).toBe("v21");
  rigged.connector.landSend({ level: 21, label: "v21" });
  await settle();

  await rigged.core.input(copyA.id, turnInput(1, "released"));
  expect(rigged.shownLabel(copyA.id)).toBe("v26");
  rigged.connector.landSend({ level: 26, label: "v26" });
  await settle();
  rigged.core.stop();
});

test("a dial press sends its target and updates the strip", async () => {
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 40, label: "v40" } });
  await rigged.core.appear(copyA);

  await rigged.core.input(copyA.id, { kind: "keyDown" });
  await rigged.core.input(copyA.id, { kind: "keyUp" });
  expect(rigged.connector.sent).toEqual([]);

  await rigged.core.input(copyA.id, { kind: "dialPress" });
  expect(rigged.shownLabel(copyA.id)).toBe("off");
  expect(rigged.connector.sent).toEqual([{ level: 0, label: "off" }]);
  rigged.connector.landSend({ level: 0, label: "off" });
  await settle();
  rigged.core.stop();
});

test("Strip tap and Long touch route to tap and longTouch with their coordinates", async () => {
  const taps: Array<readonly [number, number]> = [];
  const holds: Array<readonly [number, number]> = [];
  const rigged = dialRig({
    onTap: (x, y) => taps.push([x, y]),
    onLongTouch: (x, y) => holds.push([x, y]),
  });
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  await rigged.core.input(copyA.id, {
    kind: "stripTap",
    at: {
      x: valueOrThrow(stripCoordinate(12)),
      y: valueOrThrow(stripCoordinate(34)),
    },
  });
  await rigged.core.input(copyA.id, {
    kind: "longTouch",
    at: {
      x: valueOrThrow(stripCoordinate(56)),
      y: valueOrThrow(stripCoordinate(78)),
    },
  });

  expect(taps).toEqual([[12, 34]]);
  expect(holds).toEqual([[56, 78]]);
  rigged.core.stop();
});

test("a failed layout or hints call logs display and the dial still draws", async () => {
  const rigged = dialRig();
  rigged.surface.fail.setStripLayout = true;
  rigged.surface.fail.setHints = true;
  const copyA = dialCopy("dial-a");
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);

  expect(rigged.surface.layouts.length).toBeGreaterThanOrEqual(1);
  expect(
    rigged.surface.layouts.every(
      (entry) => entry.copy === copyA.id && entry.layout === stripLayout,
    ),
  ).toBe(true);
  expect(rigged.surface.hints).toEqual([{ copy: copyA.id, hints: dialHints }]);
  expect(rigged.shownLabel(copyA.id)).toBe("v20");
  expect(
    rigged.logs.filter(
      (entry) => entry.kind === "surfaceFailed" && entry.failed === "display",
    ).length,
  ).toBeGreaterThanOrEqual(2);
  rigged.core.stop();
});

test("property: for any sequence of Clicks and send outcomes, at most one send is in flight per Connector, the shown target equals the latest target, and after a refused or unknown send the shown state equals the last real state", async () => {
  for (let seed = 1; seed <= 40; seed += 1) {
    const rng = seeded(seed);
    const rigged = dialRig();
    const copyA = dialCopy("dial-a");
    let realLevel = 50;
    let shownLevel = 50;
    rigged.connector.answer({
      ok: true,
      data: { level: realLevel, label: `v${String(realLevel)}` },
    });
    await rigged.core.appear(copyA);

    for (let step = 0; step < 25; step += 1) {
      const action = rng.below(4);
      if (action <= 1 || rigged.connector.waitingSends() === 0) {
        const delta = rng.below(7) - 3;
        const pressed = rng.below(2) === 1;
        const stepSize = pressed ? 1 : 5;
        await rigged.core.input(
          copyA.id,
          turnInput(delta, pressed ? "pushedIn" : "released"),
        );
        const candidate = Math.max(
          0,
          Math.min(100, shownLevel + delta * stepSize),
        );
        shownLevel = candidate;
        expect(rigged.shownLabel(copyA.id)).toBe(`v${String(shownLevel)}`);
      } else {
        const outcome = rng.below(3);
        if (outcome === 0) {
          const landedTarget = rigged.connector.sent.at(-1);
          if (landedTarget === undefined)
            throw new Error("missing sent target");
          realLevel = landedTarget.level;
          rigged.connector.landSend(landedTarget);
          await settle();
          expect(rigged.shownLabel(copyA.id)).toBe(`v${String(shownLevel)}`);
        } else if (outcome === 1) {
          rigged.connector.refuseSend("refused", recordedTrace);
          await settle();
          shownLevel = realLevel;
          expect(rigged.shownLabel(copyA.id)).toBe(`v${String(realLevel)}`);
        } else {
          rigged.connector.answer({
            ok: true,
            data: { level: realLevel, label: `v${String(realLevel)}` },
          });
          rigged.connector.unknownSend(timeoutTrace);
          await settle();
          shownLevel = realLevel;
          expect(rigged.shownLabel(copyA.id)).toBe(`v${String(realLevel)}`);
        }
      }
      expect(rigged.connector.maxInFlightSends()).toBeLessThanOrEqual(1);
    }
    rigged.core.stop();
  }
});
