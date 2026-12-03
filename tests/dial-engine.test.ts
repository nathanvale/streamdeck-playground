import { expect, test } from "bun:test";
import { DialEngine } from "../plugin/dial-engine.ts";
import type { Connector, DeckActionCopy } from "../plugin/dial-engine.ts";

type FakeState = { value: number; tag: string };
type FakeCard = { label: string; stale: boolean };

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
};

function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function fakeHarness(options?: {
  read?: (
    previous: FakeState | undefined,
    remembered: string | undefined,
  ) => Promise<FakeState>;
}) {
  let nextRead: () => Promise<FakeState> = () =>
    Promise.resolve({ value: 1, tag: "v1" });
  const logs: Array<{ errorKind: "display" }> = [];
  const scheduled = new Set<() => Promise<void>>();
  const delays: number[] = [];
  const pressed: FakeState[] = [];
  const tapped: Array<{ state: FakeState; longTouch: boolean }> = [];
  const connector: Connector<FakeState, FakeCard> = {
    layout: "layouts/fake.json",
    read: (previous, remembered) =>
      options?.read ? options.read(previous, remembered) : nextRead(),
    turn: (state, clicks) =>
      clicks === 0
        ? undefined
        : {
            value: state.value + clicks,
            tag: `v${String(state.value + clicks)}`,
          },
    press: (state) => {
      pressed.push(state);
      return Promise.resolve();
    },
    tap: (state, longTouch) => {
      tapped.push({ state, longTouch });
      return Promise.resolve();
    },
    card: (state, remembered, stale) => ({
      label: state ? state.tag : (remembered ?? "empty"),
      stale,
    }),
    remember: (state) => state.tag,
  };
  const engine = new DialEngine(
    {
      log: (event) => logs.push(event),
      schedule: (callback, milliseconds) => {
        scheduled.add(callback);
        delays.push(milliseconds);
        return () => {
          scheduled.delete(callback);
        };
      },
    },
    connector,
  );
  function makeCopy(id: string, overrides?: Partial<DeckActionCopy<FakeCard>>) {
    const cards: FakeCard[] = [];
    const layouts: string[] = [];
    const saved: string[] = [];
    const action: DeckActionCopy<FakeCard> = {
      id,
      setFeedbackLayout: (layout) => {
        layouts.push(layout);
        return Promise.resolve();
      },
      setFeedback: (card) => {
        cards.push(card);
        return Promise.resolve();
      },
      saveRemembered: (value) => {
        saved.push(value);
        return Promise.resolve();
      },
      ...overrides,
    };
    return { action, cards, layouts, saved };
  }
  return {
    engine,
    makeCopy,
    logs,
    scheduled,
    delays,
    pressed,
    tapped,
    setRead: (fn: () => Promise<FakeState>) => {
      nextRead = fn;
    },
    tick: async () => {
      const callbacks = [...scheduled];
      scheduled.clear();
      for (const callback of callbacks) await callback();
    },
  };
}

test("marks card stale after two failed reads in a row and clears stale after a success", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  h.setRead(() => Promise.reject(new Error("read-1")));
  await h.tick();
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  h.setRead(() => Promise.reject(new Error("read-2")));
  await h.tick();
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v1", stale: true },
  ]);

  h.setRead(() => Promise.resolve({ value: 2, tag: "v2" }));
  await h.tick();
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v1", stale: true },
    { label: "v2", stale: false },
  ]);
  h.engine.disappear("a");
});

test("skips setFeedback when the rendered card JSON is unchanged", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  await h.tick();
  await h.tick();
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);
  h.engine.disappear("a");
});

test("disappear stops later reads and renders", async () => {
  const pending = deferred<FakeState>();
  const h = fakeHarness({ read: () => pending.promise });
  const a = h.makeCopy("a");
  const appearing = h.engine.appear(a.action);
  h.engine.disappear("a");
  pending.resolve({ value: 9, tag: "v9" });
  await appearing;
  expect(a.cards).toEqual([]);
  expect(a.saved).toEqual([]);
  expect(h.scheduled.size).toBe(0);
});

test("a replaced copy (appear twice with one id) never renders the old state", async () => {
  const firstRead = deferred<FakeState>();
  const secondRead = deferred<FakeState>();
  const firstReadStarted = deferred<void>();
  let callCount = 0;
  const h = fakeHarness({
    read: () => {
      callCount += 1;
      if (callCount === 1) {
        firstReadStarted.resolve();
        return firstRead.promise;
      }
      return secondRead.promise;
    },
  });
  const first = h.makeCopy("shared");
  const second = h.makeCopy("shared");

  const firstAppear = h.engine.appear(first.action);
  await firstReadStarted.promise;
  const secondAppear = h.engine.appear(second.action);

  firstRead.resolve({ value: 1, tag: "old-state" });
  await firstAppear;
  expect(first.cards).toEqual([]);
  expect(second.cards).toEqual([]);

  secondRead.resolve({ value: 2, tag: "new-state" });
  await secondAppear;
  expect(first.cards).toEqual([]);
  expect(second.cards).toEqual([{ label: "new-state", stale: false }]);
  h.engine.disappear("shared");
});

test("render failure logs display error and allows subsequent renders to succeed", async () => {
  let failFeedback = true;
  const h = fakeHarness();
  const a = h.makeCopy("a", {
    setFeedback: (card) => {
      if (failFeedback) return Promise.reject(new Error("strip-busy"));
      a.cards.push(card);
      return Promise.resolve();
    },
  });
  await h.engine.appear(a.action);
  expect(h.logs).toEqual([{ errorKind: "display" }]);
  expect(a.cards).toEqual([]);

  failFeedback = false;
  await h.tick();
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);
  h.engine.disappear("a");
});

test("runs at most one read at a time per copy", async () => {
  let calls = 0;
  let pending: Deferred<FakeState> | undefined;
  const h = fakeHarness({
    read: () => {
      calls += 1;
      if (calls === 1) return Promise.resolve({ value: 1, tag: "v1" });
      pending = deferred<FakeState>();
      return pending.promise;
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  const [refresh] = [...h.scheduled];
  const first = refresh?.();
  const second = refresh?.();
  expect(calls).toBe(2);
  pending?.resolve({ value: 2, tag: "v2" });
  await Promise.all([first, second]);
  expect(a.cards.at(-1)).toEqual({ label: "v2", stale: false });
  h.engine.disappear("a");
});

test("saves the remembered value only when it differs from the last saved value", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action, "v1");
  expect(a.saved).toEqual([]);

  await h.tick();
  expect(a.saved).toEqual([]);

  await h.engine.turn("a", 1);
  expect(a.saved).toEqual(["v2"]);

  h.setRead(() => Promise.resolve({ value: 2, tag: "v2" }));
  await h.tick();
  expect(a.saved).toEqual(["v2"]);
  h.engine.disappear("a");
});

test("layout failure logs display error and carries on; turn ignores non-safe-integer clicks and unknown ids", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a", {
    setFeedbackLayout: () => Promise.reject(new Error("layout-failed")),
  });
  await h.engine.appear(a.action);
  expect(h.logs).toEqual([{ errorKind: "display" }]);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  await h.engine.turn("a", Number.NaN);
  await h.engine.turn("a", 1.5);
  await h.engine.turn("a", Number.POSITIVE_INFINITY);
  await h.engine.turn("missing", 1);
  await h.engine.turn("a", 0);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  await h.engine.dialPress("a");
  await h.engine.stripTap("a", true);
  expect(h.pressed).toEqual([{ value: 1, tag: "v1" }]);
  expect(h.tapped).toEqual([
    { state: { value: 1, tag: "v1" }, longTouch: true },
  ]);
  h.engine.disappear("a");
});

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
  engine: DialEngine<FakeState, FakeCard>;
  pendingReads: Array<Deferred<FakeState>>;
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
  const action: DeckActionCopy<FakeCard> = {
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
  const pendingReads: Array<Deferred<FakeState>> = [];
  const scheduled = new Set<() => Promise<void>>();
  const connector: Connector<FakeState, FakeCard> = {
    layout: "layouts/fake.json",
    read: () => {
      const d = deferred<FakeState>();
      pendingReads.push(d);
      return d.promise;
    },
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
