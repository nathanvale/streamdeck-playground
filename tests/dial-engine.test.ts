import { expect, test } from "bun:test";
import type { ConnectorResult } from "../plugin/dial-engine.ts";
import {
  deferred,
  expectRejectedMessage,
  fakeHarness,
  makeSendGathering,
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

test("layout and render failures after disappear still log display errors", async () => {
  const layout = deferred<void>();
  const h1 = fakeHarness();
  const a1 = h1.makeCopy("a", { setFeedbackLayout: () => layout.promise });
  const appearing1 = h1.engine.appear(a1.action);
  h1.engine.disappear(a1.id);
  layout.reject(new Error("layout-failed"));
  await appearing1;
  expect(a1.cards).toEqual([]);
  expect(h1.logs).toEqual([{ errorKind: "display" }]);

  const render = deferred<void>();
  const renderStarted = deferred<void>();
  const h2 = fakeHarness();
  const a2 = h2.makeCopy("a", {
    setFeedback: () => {
      renderStarted.resolve();
      return render.promise;
    },
  });
  const appearing2 = h2.engine.appear(a2.action);
  await renderStarted.promise;
  h2.engine.disappear(a2.id);
  render.reject(new Error("render-failed"));
  await appearing2;
  expect(h2.logs).toEqual([{ errorKind: "display" }]);
});

test("send updates the strip before the send lands, keeps clicks during a send, sends one at a time, and sends the combined target next", async () => {
  const sentTargets: FakeState[] = [];
  const pendingSends: Array<Deferred<ConnectorResult<FakeState>>> = [];
  const secondSendStarted = deferred<void>();
  const secondLanded = deferred<void>();
  const h = fakeHarness({
    send: (target) => {
      sentTargets.push(target);
      const next = deferred<ConnectorResult<FakeState>>();
      pendingSends.push(next);
      if (sentTargets.length === 2) secondSendStarted.resolve();
      return next.promise;
    },
  });
  const a = h.makeCopy("a", {
    setFeedback: (card) => {
      a.cards.push(card);
      if (card.label === "landed6") secondLanded.resolve();
      return Promise.resolve();
    },
  });
  await h.engine.appear(a.action);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  await h.engine.turn(a.id, mustClicks(2));
  expect(a.cards).toEqual([
    { label: "v1", stale: false },
    { label: "v3", stale: false },
  ]);
  expect(sentTargets).toEqual([{ value: 3, tag: "v3" }]);

  await h.engine.turn(a.id, mustClicks(1));
  await h.engine.turn(a.id, mustClicks(2));
  expect(a.cards.at(-1)).toEqual({ label: "v6", stale: false });
  expect(sentTargets).toEqual([{ value: 3, tag: "v3" }]);

  pendingSends[0]?.resolve({ ok: true, data: { value: 3, tag: "v3" } });
  await secondSendStarted.promise;
  expect(sentTargets).toEqual([
    { value: 3, tag: "v3" },
    { value: 6, tag: "v6" },
  ]);
  expect(a.cards.at(-1)).toEqual({ label: "v6", stale: false });

  pendingSends[1]?.resolve({ ok: true, data: { value: 6, tag: "landed6" } });
  await secondLanded.promise;
  await h.tick();
  expect(a.cards.at(-1)).toEqual({ label: "v1", stale: false });
  h.engine.disappear(a.id);
});

test("a failed send logs its kind, restores the last real state, and leaves the dial usable", async () => {
  const sentTargets: FakeState[] = [];
  const restored = deferred<void>();
  const recovered = deferred<void>();
  let failNext = true;
  const h = fakeHarness({
    send: (target) => {
      sentTargets.push(target);
      if (failNext) {
        failNext = false;
        return Promise.resolve({ ok: false, kind: "unreachable" });
      }
      return Promise.resolve({ ok: true, data: target });
    },
  });
  const a = h.makeCopy("a", {
    setFeedback: (card) => {
      a.cards.push(card);
      if (a.cards.length === 3) restored.resolve();
      if (a.cards.length === 4) recovered.resolve();
      return Promise.resolve();
    },
  });
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(3));
  await restored.promise;
  expect(h.logs).toEqual([{ errorKind: "unreachable" }]);
  expect(a.cards.at(-1)).toEqual({ label: "v1", stale: false });

  await h.engine.turn(a.id, mustClicks(2));
  await recovered.promise;
  expect(sentTargets).toEqual([
    { value: 4, tag: "v4" },
    { value: 3, tag: "v3" },
  ]);
  expect(a.cards.at(-1)).toEqual({ label: "v3", stale: false });
  h.engine.disappear(a.id);
});

test("a read landing during an in-flight send does not overwrite the shown target", async () => {
  const pendingSend = deferred<ConnectorResult<FakeState>>();
  const h = fakeHarness({
    send: () => pendingSend.promise,
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(4));
  expect(a.cards.at(-1)).toEqual({ label: "v5", stale: false });

  h.setRead(() => Promise.resolve({ ok: true, data: { value: 2, tag: "v2" } }));
  await h.tick();
  expect(a.cards.at(-1)).toEqual({ label: "v5", stale: false });

  pendingSend.resolve({ ok: true, data: { value: 5, tag: "v5" } });
  h.setRead(() => Promise.resolve({ ok: true, data: { value: 5, tag: "v5" } }));
  await h.tick();
  expect(a.cards.at(-1)).toEqual({ label: "v5", stale: false });
  h.engine.disappear(a.id);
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
  await expectRejectedMessage(() => h.engine.turn(a.id, mustClicks(1)), "card-bug");
  expect(h.logs).toEqual([]);
  h.engine.disappear(a.id);
});

test("gathers fast Clicks into one send after quiet period or interval and reads back after each send", async () => {
  const sent: number[] = [];
  let device: FakeState = { value: 1, tag: "v1" };
  const h = fakeHarness({
    fetch: () => Promise.resolve({ ok: true, data: device }),
    send: (target) => {
      sent.push(target.value);
      device = { value: target.value, tag: `real${String(target.value)}` };
      return Promise.resolve({ ok: true, data: target });
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(50);
  await h.engine.turn(a.id, mustClicks(3));
  await h.advance(149);
  expect(sent).toEqual([]);
  await h.advance(1);
  await a.waitForCard("real6");
  expect(sent).toEqual([6]);
  expect(h.readEvents).toEqual(["ok:v1", "ok:real6"]);
  for (const gap of [120, 120, 59]) {
    await h.engine.turn(a.id, mustClicks(1));
    await h.advance(gap);
  }
  expect(sent).toEqual([6]);
  await h.advance(1);
  await a.waitForCard("real9");
  expect(sent).toEqual([6, 9]);
  expect(h.readEvents).toEqual(["ok:v1", "ok:real6", "ok:real9"]);
  h.engine.disappear(a.id);
});

test("dialPress with pressTarget sends immediately, bypasses gathering, and reads back", async () => {
  const sent: string[] = [];
  let device: FakeState = { value: 1, tag: "on" };
  const h = fakeHarness({
    fetch: () => Promise.resolve({ ok: true, data: device }),
    pressTarget: (state) => ({
      kind: "changed",
      next: state.value === 0 ? { value: 1, tag: "restoring" } : { value: 0, tag: "off" },
    }),
    send: (target) => {
      sent.push(target.tag);
      device = target.value === 0 ? { value: 0, tag: "readOff" } : { value: 5, tag: "restored5" };
      return Promise.resolve({ ok: true, data: target });
    },
    sendGathering: makeSendGathering(300, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  await h.engine.dialPress(a.id);
  await a.waitForCard("readOff");
  await h.engine.dialPress(a.id);
  await a.waitForCard("restored5");
  expect(sent).toEqual(["off", "restoring"]);
  expect(h.readEvents).toEqual(["ok:on", "ok:readOff", "ok:restored5"]);
  h.engine.disappear(a.id);
});
