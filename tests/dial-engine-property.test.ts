import { expect, test } from "bun:test";
import { DialEngine } from "../plugin/dial-engine.ts";
import type { Connector, DeckActionCopy } from "../plugin/dial-engine.ts";

type SequenceState = { value: number; tag: string };
type SequenceCard = { label: string; stale: boolean };

function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
}

type SequenceContext = {
  seed: number;
  nextRandom: () => number;
  engine: DialEngine<SequenceState, SequenceCard>;
  pendingReads: Array<PromiseWithResolvers<SequenceState>>;
  scheduled: Set<() => Promise<void>>;
  activeInstances: Map<string, { gone: boolean; seq: number }>;
  pendingOperations: Array<Promise<void>>;
  violations: string[];
  instanceSeq: number;
  readValue: number;
  renders: number;
  disappears: number;
};

function retireInstance(context: SequenceContext, id: string): void {
  const current = context.activeInstances.get(id);
  if (!current) return;
  current.gone = true;
  context.activeInstances.delete(id);
}

function runAppearStep(
  context: SequenceContext,
  id: string,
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
    item?.reject(new Error("boom"));
    return;
  }
  context.readValue += 1;
  item?.resolve({
    value: context.readValue,
    tag: `r${String(context.readValue)}`,
  });
}

function runPropertyStep(
  context: SequenceContext,
  id: string,
  step: number,
): void {
  const op = Math.floor(context.nextRandom() * 6);
  if (op === 0) {
    runAppearStep(context, id, step);
    return;
  }
  if (op === 1) {
    const clicks = Math.floor(context.nextRandom() * 7) - 3;
    context.pendingOperations.push(context.engine.turn(id, clicks));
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
  retireInstance(context, id);
  context.disappears += 1;
  context.engine.disappear(id);
}

async function runPropertySequence(
  seed: number,
): Promise<{ renders: number; disappears: number; violations: string[] }> {
  const ids = ["a", "b"] as const;
  const pendingReads: Array<PromiseWithResolvers<SequenceState>> = [];
  const scheduled = new Set<() => Promise<void>>();
  const connector: Connector<SequenceState, SequenceCard> = {
    layout: "layouts/fake.json",
    fetch: () => {
      const pending = Promise.withResolvers<SequenceState>();
      pendingReads.push(pending);
      return pending.promise;
    },
    merge: (_current, data) => data,
    turn: (state, clicks) => ({
      value: state.value + clicks,
      tag: `v${String(state.value + clicks)}`,
    }),
    press: async () => {},
    tap: async () => {},
    card: (state, remembered, stale) => ({
      label: state ? state.tag : (remembered ?? "empty"),
      stale,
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
    scheduled,
    activeInstances: new Map(),
    pendingOperations: [],
    violations: [],
    instanceSeq: 0,
    readValue: 0,
    renders: 0,
    disappears: 0,
  };

  for (let step = 0; step < 30; step += 1) {
    const id = ids[Math.floor(context.nextRandom() * ids.length)] ?? "a";
    runPropertyStep(context, id, step);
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
      value: context.readValue,
      tag: `r${String(context.readValue)}`,
    });
  }
  await Promise.all(context.pendingOperations);
  return {
    renders: context.renders,
    disappears: context.disappears,
    violations: context.violations,
  };
}

test("property: random sequences of appear, turn, read success or failure, and disappear across two ids never call setFeedback after disappear", async () => {
  let totalRenders = 0;
  let totalDisappears = 0;
  const violations: string[] = [];

  for (let seed = 1; seed <= 50; seed += 1) {
    const outcome = await runPropertySequence(seed);
    totalRenders += outcome.renders;
    totalDisappears += outcome.disappears;
    violations.push(...outcome.violations);
  }

  expect(totalRenders).toBeGreaterThan(0);
  expect(totalDisappears).toBeGreaterThan(0);
  expect(violations).toEqual([]);
});
