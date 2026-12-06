import { expect, test } from "bun:test";
import {
  milliseconds,
  stripCoordinate,
  valueOrThrow,
} from "../contract/brands.ts";
import type { ActionId } from "../index.ts";
import {
  dialCopy,
  dialHints,
  dialId,
  dialRig,
  labelKey,
  recordedTrace,
  stripLayout,
  timeoutTrace,
  turnInput,
} from "./support/dial-rig.ts";
import { seeded } from "./support/random.ts";
import { settle } from "./support/rig.ts";

test("a Turn shows its target before the send lands", async () => {
  const rigged = dialRig();
  const copyA = await rigged.placed();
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
  const copyA = await rigged.placed();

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
  const copyA = await rigged.placed();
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
  const copyA = await rigged.placed();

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
  const copyA = await rigged.placed();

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
  const copyA = await rigged.placed();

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
  const copyA = await rigged.placed();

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
  const copyA = await rigged.placed(40);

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
  const copyA = await rigged.placed();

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
  const copyA = await rigged.placed();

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

test("a Turn arriving while the landed redraw is held is sent", async () => {
  const rigged = dialRig();
  const copyA = await rigged.placed();
  await rigged.core.input(copyA.id, turnInput(1));
  expect(rigged.connector.sent).toEqual([{ level: 25, label: "v25" }]);

  rigged.surface.hold.drawStrip = true;
  rigged.connector.landSend({ level: 25, label: "real25" });
  await settle();

  const turning = rigged.core.input(copyA.id, turnInput(2));
  await settle();
  rigged.surface.hold.drawStrip = false;
  rigged.surface.release();
  await turning;
  await settle();

  expect(rigged.connector.sent).toEqual([
    { level: 25, label: "v25" },
    { level: 35, label: "v35" },
  ]);
  expect(rigged.shownLabel(copyA.id)).toBe("v35");
  expect(rigged.connector.maxInFlightSends()).toBe(1);

  rigged.connector.landSend({ level: 35, label: "real35" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real35");
  rigged.core.stop();
});

test("a Turn arriving while the refused redraw is held is sent", async () => {
  const rigged = dialRig();
  const copyA = await rigged.placed();
  await rigged.core.input(copyA.id, turnInput(1));

  rigged.surface.hold.drawStrip = true;
  rigged.connector.refuseSend("refused", recordedTrace);
  await settle();

  const turning = rigged.core.input(copyA.id, turnInput(2));
  await settle();
  rigged.surface.hold.drawStrip = false;
  rigged.surface.release();
  await turning;
  await settle();

  expect(rigged.connector.sent).toEqual([
    { level: 25, label: "v25" },
    { level: 30, label: "v30" },
  ]);
  expect(rigged.shownLabel(copyA.id)).toBe("v30");
  expect(rigged.connector.maxInFlightSends()).toBe(1);

  rigged.connector.landSend({ level: 30, label: "real30" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real30");
  rigged.core.stop();
});

test("a Turn arriving while the unknown redraw is held is sent", async () => {
  const rigged = dialRig();
  const copyA = await rigged.placed();
  await rigged.core.input(copyA.id, turnInput(1));

  rigged.surface.hold.drawStrip = true;
  rigged.connector.answer({ ok: true, data: { level: 20, label: "real20" } });
  rigged.connector.unknownSend(timeoutTrace);
  await settle();

  const turning = rigged.core.input(copyA.id, turnInput(2));
  await settle();
  rigged.surface.hold.drawStrip = false;
  rigged.surface.release();
  await turning;
  await settle();

  expect(rigged.connector.sent).toEqual([
    { level: 25, label: "v25" },
    { level: 30, label: "v30" },
  ]);
  expect(rigged.shownLabel(copyA.id)).toBe("v30");
  expect(rigged.connector.maxInFlightSends()).toBe(1);

  rigged.connector.landSend({ level: 30, label: "real30" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real30");
  rigged.core.stop();
});

test("leaving and reappearing during a send keeps at most one send in flight", async () => {
  const rigged = dialRig();
  const copyA = await rigged.placed();
  await rigged.core.input(copyA.id, turnInput(1));
  expect(rigged.connector.waitingSends()).toBe(1);

  rigged.core.disappear(copyA.id);
  rigged.connector.answer({ ok: true, data: { level: 20, label: "v20" } });
  await rigged.core.appear(copyA);
  await rigged.core.input(copyA.id, turnInput(2));

  expect(rigged.connector.maxInFlightSends()).toBe(1);
  expect(rigged.connector.waitingSends()).toBe(1);
  expect(rigged.connector.sent).toEqual([{ level: 25, label: "v25" }]);
  expect(rigged.shownLabel(copyA.id)).toBe("v30");

  rigged.connector.landSend({ level: 25, label: "real25" });
  await settle();

  expect(rigged.connector.maxInFlightSends()).toBe(1);
  expect(rigged.connector.waitingSends()).toBe(1);
  expect(rigged.connector.sent).toEqual([
    { level: 25, label: "v25" },
    { level: 30, label: "v30" },
  ]);

  rigged.connector.landSend({ level: 30, label: "real30" });
  await settle();
  expect(rigged.shownLabel(copyA.id)).toBe("real30");
  expect(rigged.connector.maxInFlightSends()).toBe(1);
  rigged.core.stop();
});

function settleRandomOutcome(
  rigged: ReturnType<typeof dialRig>,
  outcome: number,
  state: { real: number; shown: number },
): void {
  if (outcome === 0) {
    const landedTarget = rigged.connector.sent.at(-1);
    if (landedTarget === undefined) throw new Error("missing sent target");
    state.real = landedTarget.level;
    rigged.connector.landSend(landedTarget);
    return;
  }
  if (outcome === 1) {
    rigged.connector.refuseSend("refused", recordedTrace);
  } else {
    rigged.connector.unknownSend(timeoutTrace);
  }
  state.shown = state.real;
}

async function finishWaitingReads(
  rigged: ReturnType<typeof dialRig>,
  state: { real: number; shown: number },
): Promise<void> {
  while (rigged.connector.waiting() > 0) {
    rigged.connector.land({
      level: state.real,
      label: `v${String(state.real)}`,
    });
    await settle();
  }
}

async function applyRandomTurn(
  rigged: ReturnType<typeof dialRig>,
  copyId: ActionId,
  rng: ReturnType<typeof seeded>,
  state: { real: number; shown: number },
): Promise<void> {
  const delta = rng.below(7) - 3;
  const pressed = rng.below(2) === 1;
  state.shown = Math.max(
    0,
    Math.min(100, state.shown + delta * (pressed ? 1 : 5)),
  );
  await rigged.core.input(
    copyId,
    turnInput(delta, pressed ? "pushedIn" : "released"),
  );
}

async function settleWithOptionalHold(
  rigged: ReturnType<typeof dialRig>,
  copyId: ActionId,
  rng: ReturnType<typeof seeded>,
  state: { real: number; shown: number },
): Promise<void> {
  const holdDraw = rng.below(2) === 1;
  if (!holdDraw) {
    settleRandomOutcome(rigged, rng.below(3), state);
    await settle();
    await finishWaitingReads(rigged, state);
    return;
  }
  rigged.surface.hold.drawStrip = true;
  settleRandomOutcome(rigged, rng.below(3), state);
  await settle();
  const turning = applyRandomTurn(rigged, copyId, rng, state);
  await settle();
  rigged.surface.hold.drawStrip = false;
  rigged.surface.release();
  await turning;
  await settle();
  await finishWaitingReads(rigged, state);
}

async function drainRemainingSends(
  rigged: ReturnType<typeof dialRig>,
  state: { real: number; shown: number },
): Promise<void> {
  while (rigged.connector.waitingSends() > 0) {
    const target = rigged.connector.sent.at(-1);
    if (target === undefined) throw new Error("missing sent target");
    state.real = target.level;
    rigged.connector.landSend(target);
    await settle();
  }
}

async function runSendQueueSeed(seed: number): Promise<void> {
  const rng = seeded(seed);
  const rigged = dialRig();
  const copyA = dialCopy("dial-a");
  const state = { real: 50, shown: 50 };
  rigged.connector.answer({ ok: true, data: { level: 50, label: "v50" } });
  await rigged.core.appear(copyA);
  for (let step = 0; step < 25; step += 1) {
    if (rng.below(4) <= 1 || rigged.connector.waitingSends() === 0) {
      await applyRandomTurn(rigged, copyA.id, rng, state);
    } else {
      await settleWithOptionalHold(rigged, copyA.id, rng, state);
    }
    expect(rigged.shownLabel(copyA.id)).toBe(`v${String(state.shown)}`);
    expect(rigged.connector.maxInFlightSends()).toBeLessThanOrEqual(1);
  }
  await drainRemainingSends(rigged, state);
  expect(state.real).toBe(state.shown);
  expect(rigged.shownLabel(copyA.id)).toBe(`v${String(state.shown)}`);
  rigged.core.stop();
}

test("property: for any sequence of Clicks and send outcomes, at most one send is in flight per Connector, the shown target equals the latest target, and after a refused or unknown send the shown state equals the last real state", async () => {
  for (let seed = 1; seed <= 40; seed += 1) await runSendQueueSeed(seed);
});
