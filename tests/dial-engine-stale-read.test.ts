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
