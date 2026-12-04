import { expect, test } from "bun:test";
import { actionId, clicks } from "../plugin/brands.ts";
import type { ActionId, Clicks } from "../plugin/brands.ts";
import { DialEngine } from "../plugin/dial-engine.ts";
import type {
  Connector,
  ConnectorResult,
  DeckActionCopy,
} from "../plugin/dial-engine.ts";
import {
  fakeHarness,
  makeSendGathering,
} from "./support/dial-engine-harness.ts";
import type { FakeState } from "./support/dial-engine-harness.ts";

type SequenceState = {
  readonly value: number;
  readonly tag: string;
  readonly copy: string;
};
type SequenceCard = { readonly label: string; readonly stale: boolean };

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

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

type SequenceContext = {
  seed: number;
  nextRandom: () => number;
  engine: DialEngine<SequenceState, SequenceCard>;
  pendingReads: Array<PromiseWithResolvers<ConnectorResult<SequenceState>>>;
  pendingSends: Array<{
    readonly target: SequenceState;
    readonly deferred: PromiseWithResolvers<ConnectorResult<SequenceState>>;
  }>;
  scheduled: Set<() => Promise<void>>;
  activeInstances: Map<ActionId, { gone: boolean; seq: number }>;
  pendingOperations: Array<Promise<void>>;
  violations: string[];
  instanceSeq: number;
  readValue: number;
  renders: number;
  disappears: number;
  sendsOutstandingByCopy: Map<string, number>;
  maxSendsOutstandingPerCopy: number;
};

function retireInstance(context: SequenceContext, id: ActionId): void {
  const current = context.activeInstances.get(id);
  if (!current) return;
  current.gone = true;
  context.activeInstances.delete(id);
}

function runAppearStep(
  context: SequenceContext,
  id: ActionId,
  step: number,
): void {
  retireInstance(context, id);
  context.instanceSeq += 1;
  const instance = { gone: false, seq: context.instanceSeq };
  context.activeInstances.set(id, instance);
  const action: DeckActionCopy<SequenceCard> = {
    id,
    setFeedbackLayout: () => Promise.resolve(),
    setFeedback: () => {
      context.renders += 1;
      if (instance.gone) {
        context.violations.push(
          `seed=${String(context.seed)} step=${String(step)} id=${id} seq=${String(instance.seq)}`,
        );
      }
      return Promise.resolve();
    },
    saveRemembered: () => Promise.resolve(),
  };
  context.pendingOperations.push(
    context.engine.appear(action, String(instance.seq)),
  );
}

function settleRandomRead(context: SequenceContext, fail: boolean): void {
  if (context.pendingReads.length === 0) return;
  const index = Math.floor(context.nextRandom() * context.pendingReads.length);
  const [item] = context.pendingReads.splice(index, 1);
  if (fail) {
    item?.resolve({ ok: false, kind: "feed" });
    return;
  }
  context.readValue += 1;
  item?.resolve({
    ok: true,
    data: {
      value: context.readValue,
      tag: `r${String(context.readValue)}`,
      copy: "",
    },
  });
}

function settleSendOutstanding(
  context: SequenceContext,
  target: SequenceState,
): void {
  const outstanding = context.sendsOutstandingByCopy.get(target.copy) ?? 0;
  context.sendsOutstandingByCopy.set(target.copy, outstanding - 1);
}

function settleRandomSend(context: SequenceContext, fail: boolean): void {
  if (context.pendingSends.length === 0) return;
  const index = Math.floor(context.nextRandom() * context.pendingSends.length);
  const [item] = context.pendingSends.splice(index, 1);
  if (!item) return;
  settleSendOutstanding(context, item.target);
  if (fail) {
    item.deferred.resolve({ ok: false, kind: "unreachable" });
    return;
  }
  item.deferred.resolve({ ok: true, data: item.target });
}

function runPropertyStep(
  context: SequenceContext,
  id: ActionId,
  step: number,
  withSend: boolean,
): void {
  const op = Math.floor(context.nextRandom() * (withSend ? 8 : 6));
  if (op === 0) {
    runAppearStep(context, id, step);
    return;
  }
  if (op === 1) {
    const delta = Math.floor(context.nextRandom() * 7) - 3;
    context.pendingOperations.push(context.engine.turn(id, mustClicks(delta)));
    return;
  }
  if (op === 2 || op === 3) {
    settleRandomRead(context, op === 3);
    return;
  }
  if (op === 4 && context.scheduled.size > 0) {
    const callbacks = [...context.scheduled];
    context.scheduled.clear();
    for (const callback of callbacks)
      context.pendingOperations.push(callback());
    return;
  }
  if (withSend && (op === 6 || op === 7)) {
    settleRandomSend(context, op === 7);
    return;
  }
  retireInstance(context, id);
  context.disappears += 1;
  context.engine.disappear(id);
}

async function runPropertySequence(
  seed: number,
  withSend: boolean,
): Promise<{
  renders: number;
  disappears: number;
  violations: string[];
  maxSendsOutstandingPerCopy: number;
}> {
  const ids = [mustActionId("a"), mustActionId("b")] as const;
  const pendingReads: Array<
    PromiseWithResolvers<ConnectorResult<SequenceState>>
  > = [];
  const pendingSends: Array<{
    readonly target: SequenceState;
    readonly deferred: PromiseWithResolvers<ConnectorResult<SequenceState>>;
  }> = [];
  const scheduled = new Set<() => Promise<void>>();
  const connector: Connector<SequenceState, SequenceCard> = {
    layout: "layouts/fake.json",
    fetch: () => {
      const pending = Promise.withResolvers<ConnectorResult<SequenceState>>();
      pendingReads.push(pending);
      return pending.promise;
    },
    merge: (_current, data, remembered) => ({
      ...data,
      copy: remembered ?? "",
    }),
    turn: (state, delta) =>
      delta === 0
        ? { kind: "unchanged" }
        : {
            kind: "changed",
            next: {
              value: state.value + delta,
              tag: `v${String(state.value + delta)}`,
              copy: state.copy,
            },
          },
    ...(withSend
      ? {
          send: (target: SequenceState) => {
            const outstanding =
              (context.sendsOutstandingByCopy.get(target.copy) ?? 0) + 1;
            context.sendsOutstandingByCopy.set(target.copy, outstanding);
            if (outstanding > context.maxSendsOutstandingPerCopy) {
              context.maxSendsOutstandingPerCopy = outstanding;
            }
            const deferred =
              Promise.withResolvers<ConnectorResult<SequenceState>>();
            pendingSends.push({ target, deferred });
            return deferred.promise;
          },
        }
      : {}),
    press: async () => {},
    tap: async () => {},
    card: (copy, remembered, freshness) => ({
      label: copy.kind === "read" ? copy.state.tag : (remembered ?? "empty"),
      stale: freshness === "stale",
    }),
    remember: (state) => state.tag,
  };
  const context: SequenceContext = {
    seed,
    nextRandom: mulberry32(seed),
    engine: new DialEngine(
      {
        log: () => {},
        schedule: (callback) => {
          scheduled.add(callback);
          return () => {
            scheduled.delete(callback);
          };
        },
      },
      connector,
    ),
    pendingReads,
    pendingSends,
    scheduled,
    activeInstances: new Map(),
    pendingOperations: [],
    violations: [],
    instanceSeq: 0,
    readValue: 0,
    renders: 0,
    disappears: 0,
    sendsOutstandingByCopy: new Map(),
    maxSendsOutstandingPerCopy: 0,
  };

  for (let step = 0; step < 30; step += 1) {
    const id = ids[Math.floor(context.nextRandom() * ids.length)] ?? ids[0];
    runPropertyStep(context, id, step, withSend);
    await Promise.resolve();
    await Promise.resolve();
  }

  for (const id of ids) {
    retireInstance(context, id);
    context.engine.disappear(id);
  }
  while (context.pendingReads.length > 0) {
    const item = context.pendingReads.shift();
    context.readValue += 1;
    item?.resolve({
      ok: true,
      data: {
        value: context.readValue,
        tag: `r${String(context.readValue)}`,
        copy: "",
      },
    });
  }
  while (context.pendingSends.length > 0) {
    const item = context.pendingSends.shift();
    if (item) {
      settleSendOutstanding(context, item.target);
      item.deferred.resolve({ ok: true, data: item.target });
    }
  }
  await Promise.all(context.pendingOperations);
  return {
    renders: context.renders,
    disappears: context.disappears,
    violations: context.violations,
    maxSendsOutstandingPerCopy: context.maxSendsOutstandingPerCopy,
  };
}

test("property: random sequences of appear, turn, read success or failure, and disappear across two ids never call setFeedback after disappear", async () => {
  let totalRenders = 0;
  let totalDisappears = 0;
  const violations: string[] = [];

  for (let seed = 1; seed <= 50; seed += 1) {
    const outcome = await runPropertySequence(seed, false);
    totalRenders += outcome.renders;
    totalDisappears += outcome.disappears;
    violations.push(...outcome.violations);
  }

  expect(totalRenders).toBeGreaterThan(0);
  expect(totalDisappears).toBeGreaterThan(0);
  expect(violations).toEqual([]);
});

test("property: random sequences with send never call setFeedback after disappear and never exceed one in-flight send per copy", async () => {
  let totalRenders = 0;
  let totalDisappears = 0;
  const violations: string[] = [];
  let maxOutstandingPerCopy = 0;

  const sendHeavySeeds = [14, 315, 351];
  const seeds = [
    ...sendHeavySeeds,
    ...Array.from({ length: 50 }, (_, index) => 101 + index),
  ];
  for (const seed of seeds) {
    const outcome = await runPropertySequence(seed, true);
    totalRenders += outcome.renders;
    totalDisappears += outcome.disappears;
    violations.push(...outcome.violations);
    if (outcome.maxSendsOutstandingPerCopy > maxOutstandingPerCopy) {
      maxOutstandingPerCopy = outcome.maxSendsOutstandingPerCopy;
    }
  }

  expect(totalRenders).toBeGreaterThan(0);
  expect(totalDisappears).toBeGreaterThan(0);
  expect(maxOutstandingPerCopy).toBeGreaterThan(0);
  expect(maxOutstandingPerCopy).toBeLessThanOrEqual(1);
  expect(violations).toEqual([]);
});

function clampLevel(value: number): number {
  return Math.min(100, Math.max(1, value));
}

async function runSpinProperty(seed: number): Promise<{
  sends: number;
  readBacks: number;
}> {
  const nextRandom = mulberry32(seed);
  const interval = 300;
  const quietPeriod = 300;
  const start = 1 + Math.floor(nextRandom() * 100);
  const direction = nextRandom() < 0.5 ? 1 : -1;
  const turnCount = 1 + Math.floor(nextRandom() * 20);
  const events: Array<"send" | "read"> = [];
  const sentTargets: FakeState[] = [];
  let device: FakeState = { value: start, tag: `v${String(start)}` };
  let appeared = false;

  const h = fakeHarness({
    fetch: () => {
      if (appeared) events.push("read");
      return Promise.resolve({ ok: true, data: device });
    },
    turn: (state, delta) => {
      const next = clampLevel(state.value + delta);
      if (next === state.value) return { kind: "unchanged" };
      return {
        kind: "changed",
        next: { value: next, tag: `v${String(next)}` },
      };
    },
    send: (target) => {
      sentTargets.push(target);
      device = { value: target.value, tag: `real${String(target.value)}` };
      events.push("send");
      return Promise.resolve({ ok: true, data: target });
    },
    sendGathering: makeSendGathering(quietPeriod, interval),
  });

  const a = h.makeCopy("spin");
  await h.engine.appear(a.action);
  appeared = true;

  let totalClicks = 0;
  let duration = 0;
  for (let index = 0; index < turnCount; index += 1) {
    if (index > 0) {
      const gap = Math.floor(nextRandom() * 350);
      duration += gap;
      await h.advance(gap);
    }
    const magnitude = 1 + Math.floor(nextRandom() * 6);
    const delta = direction * magnitude;
    totalClicks += delta;
    await h.engine.turn(a.id, mustClicks(delta));
  }

  const expectedTarget = clampLevel(start + totalClicks);
  await h.advance(quietPeriod + interval);
  if (expectedTarget !== start) {
    await a.waitForCard(`real${String(expectedTarget)}`);
  }

  const maxAllowedSends = Math.floor(duration / interval) + 1;
  expect(sentTargets.length).toBeLessThanOrEqual(maxAllowedSends);
  if (expectedTarget !== start) {
    expect(sentTargets.length).toBeGreaterThan(0);
    expect(sentTargets.at(-1)?.value).toBe(expectedTarget);
    expect(a.cards.at(-1)).toEqual({
      label: `real${String(expectedTarget)}`,
      stale: false,
    });
  }
  const sendCount = events.filter((event) => event === "send").length;
  const readCount = events.filter((event) => event === "read").length;
  expect(readCount).toBe(sendCount);
  for (let index = 0; index < events.length; index += 2) {
    expect(events[index]).toBe("send");
    expect(events[index + 1]).toBe("read");
  }

  h.engine.disappear(a.id);
  return { sends: sendCount, readBacks: readCount };
}

test("property: random spins bound sends by duration/interval + 1, match clamped sum, and read back after every landed send", async () => {
  let totalSends = 0;
  let totalReadBacks = 0;
  for (let seed = 1; seed <= 60; seed += 1) {
    const result = await runSpinProperty(seed);
    totalSends += result.sends;
    totalReadBacks += result.readBacks;
  }
  expect(totalSends).toBeGreaterThan(0);
  expect(totalReadBacks).toBe(totalSends);
});
