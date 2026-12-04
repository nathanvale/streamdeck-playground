import { expect, test } from "bun:test";
import type { ConnectorResult } from "../plugin/dial-engine.ts";
import {
  deferred,
  fakeHarness,
  makeSendGathering,
  mustClicks,
} from "./support/dial-engine-harness.ts";
import type { Deferred, FakeState } from "./support/dial-engine-harness.ts";

test("Turns during an in-flight send keep gathering and send after it settles", async () => {
  const sent: FakeState[] = [];
  const pending: Array<Deferred<ConnectorResult<FakeState>>> = [];
  const h = fakeHarness({
    send: (target) => {
      sent.push(target);
      const next = deferred<ConnectorResult<FakeState>>();
      pending.push(next);
      return next.promise;
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(150);
  expect(sent).toEqual([{ value: 3, tag: "v3" }]);

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(50);
  await h.engine.turn(a.id, mustClicks(3));
  expect(a.cards.at(-1)).toEqual({ label: "v8", stale: false });

  pending[0]?.resolve({ ok: true, data: { value: 3, tag: "v3" } });
  await Promise.resolve();
  await Promise.resolve();
  expect(sent).toEqual([{ value: 3, tag: "v3" }]);

  await h.advance(149);
  expect(sent).toEqual([{ value: 3, tag: "v3" }]);
  await h.advance(1);
  expect(sent).toEqual([
    { value: 3, tag: "v3" },
    { value: 8, tag: "v8" },
  ]);

  pending[1]?.resolve({ ok: true, data: { value: 8, tag: "v8" } });
  await Promise.resolve();
  h.engine.disappear(a.id);
});

test("when a gather timer fires during an in-flight send, the gathered target sends as soon as the in-flight send settles", async () => {
  const sent: FakeState[] = [];
  const pending: Array<Deferred<ConnectorResult<FakeState>>> = [];
  const secondStarted = deferred<void>();
  const h = fakeHarness({
    send: (target) => {
      sent.push(target);
      const next = deferred<ConnectorResult<FakeState>>();
      pending.push(next);
      if (sent.length === 2) secondStarted.resolve();
      return next.promise;
    },
    sendGathering: makeSendGathering(100, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(100);
  expect(sent).toEqual([{ value: 3, tag: "v3" }]);

  await h.engine.turn(a.id, mustClicks(4));
  await h.advance(100);
  expect(sent).toEqual([{ value: 3, tag: "v3" }]);

  await h.engine.turn(a.id, mustClicks(1));
  expect(a.cards.at(-1)).toEqual({ label: "v8", stale: false });

  pending[0]?.resolve({ ok: true, data: { value: 3, tag: "v3" } });
  await secondStarted.promise;
  expect(sent).toEqual([
    { value: 3, tag: "v3" },
    { value: 8, tag: "v8" },
  ]);

  pending[1]?.resolve({ ok: true, data: { value: 8, tag: "v8" } });
  await Promise.resolve();
  h.engine.disappear(a.id);
});

test("disappear cancels pending gather timers so no send runs after disappear", async () => {
  const sent: FakeState[] = [];
  const h = fakeHarness({
    send: (target) => {
      sent.push(target);
      return Promise.resolve({ ok: true, data: target });
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(3));
  h.engine.disappear(a.id);
  expect(h.scheduled.size).toBe(0);
  await h.advance(500);
  expect(sent).toEqual([]);
});

test("a failed send clears any gathered clicks and restores the last real state", async () => {
  const sent: FakeState[] = [];
  const pending = deferred<ConnectorResult<FakeState>>();
  const h = fakeHarness({
    send: (target) => {
      sent.push(target);
      return pending.promise;
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(150);
  await h.engine.turn(a.id, mustClicks(3));

  pending.resolve({ ok: false, kind: "unreachable" });
  await a.waitForCard("v1");
  await h.advance(500);

  expect(sent).toEqual([{ value: 3, tag: "v3" }]);
  expect(h.logs).toEqual([{ errorKind: "unreachable" }]);
  expect(a.cards.at(-1)).toEqual({ label: "v1", stale: false });
  h.engine.disappear(a.id);
});

test("read-back after a landed send corrects drift", async () => {
  let reads = 0;
  let nextRead: ConnectorResult<FakeState> = {
    ok: true,
    data: { value: 1, tag: "v1" },
  };
  const h = fakeHarness({
    fetch: () => {
      reads += 1;
      return Promise.resolve(nextRead);
    },
    send: (target) => {
      nextRead = { ok: true, data: { value: 8, tag: "drifted8" } };
      return Promise.resolve({ ok: true, data: target });
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  expect(reads).toBe(1);

  await h.engine.turn(a.id, mustClicks(4));
  await h.advance(150);
  await a.waitForCard("drifted8");
  expect(reads).toBe(2);
  expect(a.cards.at(-1)).toEqual({ label: "drifted8", stale: false });
  h.engine.disappear(a.id);
});

test("a failed send logs its error kind, drops queued Clicks, and reads back the real state", async () => {
  let reads = 0;
  let nextRead: ConnectorResult<FakeState> = {
    ok: true,
    data: { value: 1, tag: "v1" },
  };
  const sent: FakeState[] = [];
  const pending = deferred<ConnectorResult<FakeState>>();
  const h = fakeHarness({
    fetch: () => {
      reads += 1;
      return Promise.resolve(nextRead);
    },
    send: (target) => {
      sent.push(target);
      return pending.promise;
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  expect(reads).toBe(1);

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(150);
  await h.engine.turn(a.id, mustClicks(3));

  nextRead = { ok: true, data: { value: 3, tag: "applied3" } };
  pending.resolve({ ok: false, kind: "refused" });
  await a.waitForCard("applied3");
  await h.advance(500);

  expect(reads).toBe(2);
  expect(sent).toEqual([{ value: 3, tag: "v3" }]);
  expect(h.logs).toEqual([{ errorKind: "refused" }]);
  expect(a.cards.at(-1)).toEqual({ label: "applied3", stale: false });
  h.engine.disappear(a.id);
});

test("read-back runs before the next send when a send lands while queued Clicks are still gathering", async () => {
  const events: string[] = [];
  const pending: Array<Deferred<ConnectorResult<FakeState>>> = [];
  const firstRead = deferred<void>();
  const secondStarted = deferred<void>();
  let appeared = false;
  let device: FakeState = { value: 1, tag: "v1" };
  const h = fakeHarness({
    fetch: () => {
      if (appeared) {
        events.push("read");
        firstRead.resolve();
      }
      return Promise.resolve({ ok: true, data: device });
    },
    send: (target) => {
      events.push(`send:${String(target.value)}`);
      const next = deferred<ConnectorResult<FakeState>>();
      pending.push(next);
      if (pending.length === 2) secondStarted.resolve();
      return next.promise;
    },
    sendGathering: makeSendGathering(150, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  appeared = true;

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(150);
  await h.engine.turn(a.id, mustClicks(5));

  device = { value: 3, tag: "real3" };
  pending[0]?.resolve({ ok: true, data: { value: 3, tag: "v3" } });
  await firstRead.promise;

  await h.advance(150);
  await secondStarted.promise;
  expect(events).toEqual(["send:3", "read", "send:8"]);

  device = { value: 8, tag: "real8" };
  pending[1]?.resolve({ ok: true, data: { value: 8, tag: "v8" } });
  await a.waitForCard("real8");
  expect(events).toEqual(["send:3", "read", "send:8", "read"]);
  h.engine.disappear(a.id);
});

test("read-back runs before the next send when a send lands while queued Clicks are ready to send", async () => {
  const events: string[] = [];
  const pending: Array<Deferred<ConnectorResult<FakeState>>> = [];
  const secondStarted = deferred<void>();
  let appeared = false;
  let device: FakeState = { value: 1, tag: "v1" };
  const h = fakeHarness({
    fetch: () => {
      if (appeared) events.push("read");
      return Promise.resolve({ ok: true, data: device });
    },
    send: (target) => {
      events.push(`send:${String(target.value)}`);
      const next = deferred<ConnectorResult<FakeState>>();
      pending.push(next);
      if (pending.length === 2) secondStarted.resolve();
      return next.promise;
    },
    sendGathering: makeSendGathering(100, 300),
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);
  appeared = true;

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(100);
  await h.engine.turn(a.id, mustClicks(5));
  await h.advance(100);

  device = { value: 3, tag: "real3" };
  pending[0]?.resolve({ ok: true, data: { value: 3, tag: "v3" } });
  await secondStarted.promise;
  expect(events).toEqual(["send:3", "read", "send:8"]);

  device = { value: 8, tag: "real8" };
  pending[1]?.resolve({ ok: true, data: { value: 8, tag: "v8" } });
  await a.waitForCard("real8");
  expect(events).toEqual(["send:3", "read", "send:8", "read"]);
  h.engine.disappear(a.id);
});
