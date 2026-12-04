import { expect, test } from "bun:test";
import type { ConnectorResult } from "../plugin/dial-engine.ts";
import {
  deferred,
  fakeHarness,
  mustClicks,
} from "./support/dial-engine-harness.ts";
import type { FakeState } from "./support/dial-engine-harness.ts";

test("a read that started before a send landed does not overwrite it", async () => {
  const sentTargets: FakeState[] = [];
  const landed = deferred<void>();
  const pendingRead = deferred<ConnectorResult<FakeState>>();
  const h = fakeHarness({
    send: (target) => {
      sentTargets.push(target);
      return Promise.resolve({
        ok: true,
        data: { value: target.value, tag: `landed${String(target.value)}` },
      });
    },
  });
  const a = h.makeCopy("a", {
    setFeedback: (card) => {
      a.cards.push(card);
      if (card.label === "landed5") landed.resolve();
      return Promise.resolve();
    },
  });
  await h.engine.appear(a.action);
  expect(a.cards).toEqual([{ label: "v1", stale: false }]);

  h.setRead(() => pendingRead.promise);
  const reading = h.tick();
  h.setRead(() =>
    Promise.resolve({ ok: true, data: { value: 5, tag: "landed5" } }),
  );
  await h.engine.turn(a.id, mustClicks(4));
  await landed.promise;

  pendingRead.resolve({ ok: true, data: { value: 1, tag: "v1" } });
  await reading;
  expect(a.cards.at(-1)).toEqual({ label: "landed5", stale: false });

  await h.engine.turn(a.id, mustClicks(1));
  expect(sentTargets).toEqual([
    { value: 5, tag: "v5" },
    { value: 6, tag: "v6" },
  ]);
  h.engine.disappear(a.id);
});

test("a read-back for send A that resolves after send B has landed keeps B", async () => {
  const sentTargets: FakeState[] = [];
  const readBackAStarted = deferred<void>();
  const readBackA = deferred<ConnectorResult<FakeState>>();
  let fetchCount = 0;
  const h = fakeHarness({
    fetch: () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return Promise.resolve({ ok: true, data: { value: 1, tag: "v1" } });
      }
      if (fetchCount === 2) {
        readBackAStarted.resolve();
        return readBackA.promise;
      }
      return Promise.resolve({ ok: true, data: { value: 7, tag: "realB" } });
    },
    send: (target) => {
      sentTargets.push(target);
      const label =
        sentTargets.length === 1
          ? "landedA"
          : sentTargets.length === 2
            ? "landedB"
            : `landed${String(target.value)}`;
      return Promise.resolve({
        ok: true,
        data: { value: target.value, tag: label },
      });
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(2));
  await readBackAStarted.promise;

  await h.engine.turn(a.id, mustClicks(4));
  await a.waitForCard("realB");

  readBackA.resolve({ ok: true, data: { value: 3, tag: "staleA" } });
  await readBackA.promise;

  await h.engine.turn(a.id, mustClicks(1));
  expect(a.cards.map((card) => card.label)).toEqual([
    "v1",
    "v3",
    "landedA",
    "v7",
    "landedB",
    "realB",
    "v8",
  ]);
  expect(sentTargets).toEqual([
    { value: 3, tag: "v3" },
    { value: 7, tag: "v7" },
    { value: 8, tag: "v8" },
  ]);
  h.engine.disappear(a.id);
});

test("a read-back for send A that resolves after send B has failed keeps B's read-back", async () => {
  const sentTargets: FakeState[] = [];
  const readBackAStarted = deferred<void>();
  const readBackA = deferred<ConnectorResult<FakeState>>();
  let fetchCount = 0;
  const h = fakeHarness({
    fetch: () => {
      fetchCount += 1;
      if (fetchCount === 1) {
        return Promise.resolve({ ok: true, data: { value: 1, tag: "v1" } });
      }
      if (fetchCount === 2) {
        readBackAStarted.resolve();
        return readBackA.promise;
      }
      return Promise.resolve({ ok: true, data: { value: 9, tag: "realB" } });
    },
    send: (target) => {
      sentTargets.push(target);
      if (sentTargets.length === 2) {
        return Promise.resolve({ ok: false, kind: "unreachable" });
      }
      const label =
        sentTargets.length === 1 ? "landedA" : `landed${String(target.value)}`;
      return Promise.resolve({
        ok: true,
        data: { value: target.value, tag: label },
      });
    },
  });
  const a = h.makeCopy("a");
  await h.engine.appear(a.action);

  await h.engine.turn(a.id, mustClicks(2));
  await readBackAStarted.promise;

  await h.engine.turn(a.id, mustClicks(4));
  await a.waitForCard("realB");

  readBackA.resolve({ ok: true, data: { value: 3, tag: "staleA" } });
  await readBackA.promise;

  await h.engine.turn(a.id, mustClicks(1));
  expect(h.logs).toEqual([{ errorKind: "unreachable" }]);
  expect(a.cards.map((card) => card.label)).toEqual([
    "v1",
    "v3",
    "landedA",
    "v7",
    "landedA",
    "realB",
    "v10",
  ]);
  expect(sentTargets).toEqual([
    { value: 3, tag: "v3" },
    { value: 7, tag: "v7" },
    { value: 10, tag: "v10" },
  ]);
  h.engine.disappear(a.id);
});
