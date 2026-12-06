import { expect, test } from "bun:test";
import type { ActionId } from "../index.ts";
import {
  dialCopy,
  dialRig,
  recordedTrace,
  timeoutTrace,
  turnInput,
} from "./support/dial-rig.ts";
import { seeded } from "./support/random.ts";
import { settle } from "./support/rig.ts";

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
    if (rigged.connector.waiting() > 0 && rng.below(2) === 1)
      await applyRandomTurn(rigged, copyId, rng, state);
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

function assertReconciledWhenIdle(rigged: ReturnType<typeof dialRig>): void {
  if (rigged.connector.waitingSends() > 0 || rigged.connector.waiting() > 0)
    return;
  const lastUnknown = rigged.logs.findLastIndex(
    (entry) => entry.kind === "sendUnknown",
  );
  if (lastUnknown === -1) return;
  const reconciled = rigged.logs
    .slice(lastUnknown + 1)
    .some(
      (entry) => entry.kind === "readLanded" || entry.kind === "sendLanded",
    );
  expect(reconciled).toBe(true);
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
    assertReconciledWhenIdle(rigged);
  }
  await drainRemainingSends(rigged, state);
  await finishWaitingReads(rigged, state);
  expect(state.real).toBe(state.shown);
  expect(rigged.shownLabel(copyA.id)).toBe(`v${String(state.shown)}`);
  assertReconciledWhenIdle(rigged);
  rigged.core.stop();
}

test("property: for any sequence of Clicks and send outcomes, at most one send is in flight per Connector, the shown target equals the latest target, and after a refused or unknown send the shown state equals the last real state, and every unknown send reconciles once idle", async () => {
  for (let seed = 1; seed <= 40; seed += 1) await runSendQueueSeed(seed);
});
