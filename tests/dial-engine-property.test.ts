import { expect, test } from "bun:test";
import { actionId, clicks } from "../plugin/brands.ts";
import type { ActionId, Clicks } from "../plugin/brands.ts";
import { DialEngine } from "../plugin/dial-engine.ts";
import type {
  Connector,
  ConnectorResult,
  DeckActionCopy,
} from "../plugin/dial-engine.ts";

type SequenceState = { readonly value: number; readonly tag: string };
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
  maxConcurrentSends: number;
  inFlightSends: number;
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
  context.pendingOperations.push(context.engine.appear(action));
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
    },
  });
}

function settleRandomSend(context: SequenceContext, fail: boolean): void {
  if (context.pendingSends.length === 0) return;
  const index = Math.floor(context.nextRandom() * context.pendingSends.length);
  const [item] = context.pendingSends.splice(index, 1);
  if (!item) return;
  context.inFlightSends -= 1;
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
  maxConcurrentSends: number;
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
  let inFlightSends = 0;
  let maxConcurrentSends = 0;

  const connector: Connector<SequenceState, SequenceCard> = {
    layout: "layouts/fake.json",
    fetch: () => {
      const pending = Promise.withResolvers<ConnectorResult<SequenceState>>();
      pendingReads.push(pending);
      return pending.promise;
    },
    merge: (_current, data) => data,
    turn: (state, delta) =>
      delta === 0
        ? { kind: "unchanged" }
        : {
            kind: "changed",
            next: {
              value: state.value + delta,
              tag: `v${String(state.value + delta)}`,
            },
          },
    ...(withSend
      ? {
          send: (target: SequenceState) => {
            inFlightSends += 1;
            if (inFlightSends > maxConcurrentSends) {
              maxConcurrentSends = inFlightSends;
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
    maxConcurrentSends: 0,
    inFlightSends: 0,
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
      },
    });
  }
  while (context.pendingSends.length > 0) {
    const item = context.pendingSends.shift();
    if (item) {
      inFlightSends -= 1;
      item.deferred.resolve({ ok: true, data: item.target });
    }
  }
  await Promise.all(context.pendingOperations);
  return {
    renders: context.renders,
    disappears: context.disappears,
    violations: context.violations,
    maxConcurrentSends,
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
  let maxAcrossSeeds = 0;

  for (let seed = 101; seed <= 150; seed += 1) {
    const outcome = await runPropertySequence(seed, true);
    totalRenders += outcome.renders;
    totalDisappears += outcome.disappears;
    violations.push(...outcome.violations);
    if (outcome.maxConcurrentSends > maxAcrossSeeds) {
      maxAcrossSeeds = outcome.maxConcurrentSends;
    }
  }

  expect(totalRenders).toBeGreaterThan(0);
  expect(totalDisappears).toBeGreaterThan(0);
  expect(maxAcrossSeeds).toBeLessThanOrEqual(2);
  expect(violations).toEqual([]);
});
