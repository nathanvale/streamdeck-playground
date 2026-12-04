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
  fetch?: () => Promise<FakeState>;
  merge?: (
    current: FakeState | undefined,
    data: FakeState,
    remembered: string | undefined,
  ) => FakeState;
}) {
  let nextRead: () => Promise<FakeState> = () =>
    Promise.resolve({ value: 1, tag: "v1" });
  const logs: Array<{ errorKind: "display" }> = [];
  const readEvents: string[] = [];
  const scheduled = new Set<() => Promise<void>>();
  const delays: number[] = [];
  const pressed: FakeState[] = [];
  const tapped: Array<{ state: FakeState; longTouch: boolean }> = [];
  const connector: Connector<FakeState, FakeCard> = {
    layout: "layouts/fake.json",
    fetch: () => (options?.fetch ? options.fetch() : nextRead()),
    merge: (current, data, remembered) =>
      options?.merge ? options.merge(current, data, remembered) : data,
    onRead: (data) => {
      readEvents.push(`ok:${data.tag}`);
    },
    onReadFailure: () => {
      readEvents.push("fail");
    },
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
    readEvents,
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
  const h = fakeHarness({ fetch: () => pending.promise });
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
    fetch: () => {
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
    fetch: () => {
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

test("Turn during a held read is preserved when the read completes", async () => {
  let calls = 0;
  const held = deferred<void>();
  const h = fakeHarness({
    fetch: async () => {
      calls += 1;
      if (calls === 1) return { value: 1, tag: "v1" };
      await held.promise;
      return { value: 1, tag: "v1" };
    },
    merge: (current, data) => current ?? data,
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action, "v1");
  const [refresh] = [...h.scheduled];
  h.scheduled.clear();
  const refreshing = refresh?.();
  await h.engine.turn("a", 1);
  held.resolve();
  await refreshing;
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v2", stale: false },
  ]);
  expect(a.saved).toEqual(["v2"]);
  h.engine.disappear("a");
});

test("disappear during a successful read skips merge and onRead", async () => {
  const pending = deferred<FakeState>();
  const fetchStarted = deferred<void>();
  let mergeCalls = 0;
  const h = fakeHarness({
    fetch: () => {
      fetchStarted.resolve();
      return pending.promise;
    },
    merge: (_current, data) => {
      mergeCalls += 1;
      return data;
    },
  });
  const a = h.makeCopy("a");
  const appearing = h.engine.appear(a.action);
  await fetchStarted.promise;
  h.engine.disappear("a");
  pending.resolve({ value: 9, tag: "v9" });
  await appearing;
  expect(mergeCalls).toBe(0);
  expect(h.readEvents).toEqual([]);
  expect(a.cards).toEqual([]);
});

test("disappear during a failed read skips onReadFailure", async () => {
  const pending = deferred<FakeState>();
  const fetchStarted = deferred<void>();
  const h = fakeHarness({
    fetch: () => {
      fetchStarted.resolve();
      return pending.promise;
    },
  });
  const a = h.makeCopy("a");
  const appearing = h.engine.appear(a.action);
  await fetchStarted.promise;
  h.engine.disappear("a");
  pending.reject(new Error("read-failed"));
  await appearing;
  expect(h.readEvents).toEqual([]);
  expect(a.cards).toEqual([]);
});

test("layout failure after disappear still logs a display error", async () => {
  const layout = deferred<void>();
  const h = fakeHarness();
  const a = h.makeCopy("a", {
    setFeedbackLayout: () => layout.promise,
  });
  const appearing = h.engine.appear(a.action);
  h.engine.disappear("a");
  layout.reject(new Error("layout-failed"));
  await appearing;
  expect(a.cards).toEqual([]);
  expect(h.logs).toEqual([{ errorKind: "display" }]);
});

test("render failure after disappear still logs a display error", async () => {
  const render = deferred<void>();
  const renderStarted = deferred<void>();
  const h = fakeHarness();
  const a = h.makeCopy("a", {
    setFeedback: () => {
      renderStarted.resolve();
      return render.promise;
    },
  });
  const appearing = h.engine.appear(a.action);
  await renderStarted.promise;
  h.engine.disappear("a");
  render.reject(new Error("render-failed"));
  await appearing;
  expect(h.logs).toEqual([{ errorKind: "display" }]);
});
