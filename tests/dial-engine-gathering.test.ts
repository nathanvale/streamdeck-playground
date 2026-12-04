import { expect, test } from "bun:test";
import type { ConnectorResult } from "../plugin/dial-engine.ts";
import {
  deferred,
  fakeHarness,
  mustClicks,
  mustMilliseconds,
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
    sendGathering: {
      sendQuietPeriod: mustMilliseconds(150),
      sendInterval: mustMilliseconds(300),
    },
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
    sendGathering: {
      sendQuietPeriod: mustMilliseconds(100),
      sendInterval: mustMilliseconds(300),
    },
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
    sendGathering: {
      sendQuietPeriod: mustMilliseconds(150),
      sendInterval: mustMilliseconds(300),
    },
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
    sendGathering: {
      sendQuietPeriod: mustMilliseconds(150),
      sendInterval: mustMilliseconds(300),
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(2));
  await h.advance(150);
  await h.engine.turn(a.id, mustClicks(3));

  pending.resolve({ ok: false, kind: "unreachable" });
  await Promise.resolve();
  await Promise.resolve();
  await h.advance(500);

  expect(sent).toEqual([{ value: 3, tag: "v3" }]);
  expect(h.logs).toEqual([{ errorKind: "unreachable" }]);
  expect(a.cards.at(-1)).toEqual({ label: "v1", stale: false });
  h.engine.disappear(a.id);
});
