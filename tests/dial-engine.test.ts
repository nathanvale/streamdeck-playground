import { expect, test } from "bun:test";
import type { ConnectorResult } from "../plugin/dial-engine.ts";
import {
  deferred,
  expectRejectedMessage,
  fakeHarness,
  mustActionId,
  mustClicks,
} from "./support/dial-engine-harness.ts";
import type { Deferred, FakeState } from "./support/dial-engine-harness.ts";

test("marks card stale after two failed reads in a row and clears stale after a success", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  h.setRead(() => Promise.resolve({ ok: false, kind: "feed" }));
  await h.tick();
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  h.setRead(() => Promise.resolve({ ok: false, kind: "feed" }));
  await h.tick();
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v1", stale: true },
  ]);

  h.setRead(() => Promise.resolve({ ok: true, data: { value: 2, tag: "v2" } }));
  await h.tick();
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v1", stale: true },
    { label: "v2", stale: false },
  ]);
  h.engine.disappear(a.id);
});

test("skips setFeedback when the rendered card JSON is unchanged", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  await h.tick();
  await h.tick();
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);
  h.engine.disappear(a.id);
});

test("disappear stops later reads and renders", async () => {
  const pending = deferred<ConnectorResult<FakeState>>();
  const h = fakeHarness({ fetch: () => pending.promise });
  const a = h.makeCopy("a");
  const appearing = h.engine.appear(a.action);
  h.engine.disappear(a.id);
  pending.resolve({ ok: true, data: { value: 9, tag: "v9" } });
  await appearing;
  expect(a.cards).toEqual([]);
  expect(a.saved).toEqual([]);
  expect(h.scheduled.size).toBe(0);
});

test("a replaced copy (appear twice with one id) never renders the old state", async () => {
  const firstRead = deferred<ConnectorResult<FakeState>>();
  const secondRead = deferred<ConnectorResult<FakeState>>();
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

  firstRead.resolve({ ok: true, data: { value: 1, tag: "old-state" } });
  await firstAppear;
  expect(first.cards).toEqual([]);
  expect(second.cards).toEqual([]);

  secondRead.resolve({ ok: true, data: { value: 2, tag: "new-state" } });
  await secondAppear;
  expect(first.cards).toEqual([]);
  expect(second.cards).toEqual([{ label: "new-state", stale: false }]);
  h.engine.disappear(second.id);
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
  h.engine.disappear(a.id);
});

test("runs at most one read at a time per copy", async () => {
  let calls = 0;
  let pending: Deferred<ConnectorResult<FakeState>> | undefined;
  const h = fakeHarness({
    fetch: () => {
      calls += 1;
      if (calls === 1)
        return Promise.resolve({ ok: true, data: { value: 1, tag: "v1" } });
      pending = deferred<ConnectorResult<FakeState>>();
      return pending.promise;
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  const [refresh] = [...h.scheduled];
  const first = refresh?.();
  const second = refresh?.();
  expect(calls).toBe(2);
  pending?.resolve({ ok: true, data: { value: 2, tag: "v2" } });
  await Promise.all([first, second]);
  expect(a.cards.at(-1)).toEqual({ label: "v2", stale: false });
  h.engine.disappear(a.id);
});

test("saves the remembered value only when it differs from the last saved value", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action, "v1");
  expect(a.saved).toEqual([]);

  await h.tick();
  expect(a.saved).toEqual([]);

  await h.engine.turn(a.id, mustClicks(1));
  expect(a.saved).toEqual(["v2"]);

  h.setRead(() => Promise.resolve({ ok: true, data: { value: 2, tag: "v2" } }));
  await h.tick();
  expect(a.saved).toEqual(["v2"]);
  h.engine.disappear(a.id);
});

test("layout failure logs display error and carries on; turn ignores unknown ids and unchanged turns", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a", {
    setFeedbackLayout: () => Promise.reject(new Error("layout-failed")),
  });
  await h.engine.appear(a.action);
  expect(h.logs).toEqual([{ errorKind: "display" }]);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  await h.engine.turn(mustActionId("missing"), mustClicks(1));
  await h.engine.turn(a.id, mustClicks(0));
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  await h.engine.dialPress(a.id);
  await h.engine.stripTap(a.id, "long");
  expect(h.pressed).toEqual([{ value: 1, tag: "v1" }]);
  expect(h.tapped).toEqual([{ state: { value: 1, tag: "v1" }, kind: "long" }]);
  h.engine.disappear(a.id);
});

test("Turn during a held read is preserved when the read completes", async () => {
  let calls = 0;
  const held = deferred<void>();
  const h = fakeHarness({
    fetch: async () => {
      calls += 1;
      if (calls === 1) return { ok: true, data: { value: 1, tag: "v1" } };
      await held.promise;
      return { ok: true, data: { value: 1, tag: "v1" } };
    },
    merge: (current, data) => (current.kind === "read" ? current.state : data),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action, "v1");
  const [refresh] = [...h.scheduled];
  h.scheduled.clear();
  const refreshing = refresh?.();
  await h.engine.turn(a.id, mustClicks(1));
  held.resolve();
  await refreshing;
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v2", stale: false },
  ]);
  expect(a.saved).toEqual(["v2"]);
  h.engine.disappear(a.id);
});

test("disappear during a successful read skips merge and onRead", async () => {
  const pending = deferred<ConnectorResult<FakeState>>();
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
  h.engine.disappear(a.id);
  pending.resolve({ ok: true, data: { value: 9, tag: "v9" } });
  await appearing;
  expect(mergeCalls).toBe(0);
  expect(h.readEvents).toEqual([]);
  expect(a.cards).toEqual([]);
});

test("disappear during a failed read skips onReadFailure", async () => {
  const pending = deferred<ConnectorResult<FakeState>>();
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
  h.engine.disappear(a.id);
  pending.resolve({ ok: false, kind: "feed" });
  await appearing;
  expect(h.readEvents).toEqual([]);
  expect(a.cards).toEqual([]);
});

async function expectDisplayFailureAfterDisappear(
  stage: "layout" | "render",
  message: string,
): Promise<void> {
  const failure = deferred<void>();
  const started = deferred<void>();
  const h = fakeHarness();
  const a = h.makeCopy(
    "a",
    stage === "layout"
      ? { setFeedbackLayout: () => failure.promise }
      : {
          setFeedback: () => {
            started.resolve();
            return failure.promise;
          },
        },
  );
  const appearing = h.engine.appear(a.action);
  if (stage === "render") await started.promise;
  h.engine.disappear(a.id);
  failure.reject(new Error(message));
  await appearing;
  expect(a.cards).toEqual([]);
  expect(h.logs).toEqual([{ errorKind: "display" }]);
}

test("layout failure after disappear still logs a display error", async () => {
  await expectDisplayFailureAfterDisappear("layout", "layout-failed");
});

test("render failure after disappear still logs a display error", async () => {
  await expectDisplayFailureAfterDisappear("render", "render-failed");
});

test("T1: a rejecting fetch is treated as a bug and does not mark the card stale", async () => {
  const h = fakeHarness();
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  h.setRead(() => Promise.reject(new Error("unexpected-fetch-bug")));
  await expectRejectedMessage(() => h.tick(), "unexpected-fetch-bug");
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);
  expect(h.readEvents).toEqual(["ok:v1"]);
  h.engine.disappear(a.id);
});

test("T2: a throwing merge surfaces as a bug and does not turn the card stale", async () => {
  let shouldThrow = false;
  const h = fakeHarness({
    merge: (_current, data) => {
      if (shouldThrow) throw new Error("merge-bug");
      return data;
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  shouldThrow = true;
  await expectRejectedMessage(() => h.tick(), "merge-bug");
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);
  h.engine.disappear(a.id);
});

test("T2: a throwing card surfaces as a bug instead of logging a display error", async () => {
  let shouldThrow = false;
  const h = fakeHarness({
    card: (copy, remembered, freshness) => {
      if (shouldThrow) throw new Error("card-bug");
      return {
        label: copy.kind === "read" ? copy.state.tag : (remembered ?? "empty"),
        stale: freshness === "stale",
      };
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  shouldThrow = true;
  await expectRejectedMessage(
    () => h.engine.turn(a.id, mustClicks(1)),
    "card-bug",
  );
  expect(h.logs).toEqual([]);
  h.engine.disappear(a.id);
});
