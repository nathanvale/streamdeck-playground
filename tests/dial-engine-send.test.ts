import { expect, test } from "bun:test";
import type { ConnectorResult } from "../plugin/dial-engine.ts";
import {
  deferred,
  fakeHarness,
  makeSendGathering,
  mustClicks,
} from "./support/dial-engine-harness.ts";
import type { Deferred, FakeState } from "./support/dial-engine-harness.ts";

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
      next:
        state.value === 0
          ? { value: 1, tag: "restoring" }
          : { value: 0, tag: "off" },
    }),
    send: (target) => {
      sent.push(target.tag);
      device =
        target.value === 0
          ? { value: 0, tag: "readOff" }
          : { value: 5, tag: "restored5" };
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
