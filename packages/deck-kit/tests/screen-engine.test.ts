import { expect, test } from "bun:test";
import { ada, copyOf, every, grace, idOf, rig, settle } from "./support/rig.ts";

const copy = copyOf("key-1");
const copyId = idOf("key-1");

test("an unchanged card is not drawn again", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  const drawn = rigged.surface.keys.length;

  rigged.connector.answer({ ok: true, data: ada });
  await rigged.clock.advance(every);

  expect(rigged.connector.fetches()).toBe(2);
  expect(rigged.surface.keys.length).toBe(drawn);
});

test("draws for one copy never overlap", async () => {
  const rigged = rig();
  rigged.surface.hold.drawKey = true;
  const appearing = rigged.core.appear(copy);
  await settle();
  expect(rigged.surface.active()).toBe(1);

  rigged.connector.land(ada);
  await settle();
  expect(rigged.surface.keys.length).toBe(1);

  rigged.surface.hold.drawKey = false;
  rigged.surface.release();
  await appearing;

  expect(rigged.surface.keys.length).toBe(2);
  expect(rigged.surface.overlaps()).toBe(0);
});

test("a failed draw logs display and the next change draws", async () => {
  const rigged = rig();
  rigged.surface.fail.drawKey = true;
  await rigged.placed(copy);

  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: copyOf("key-1").control,
    failed: "display",
  });
  const failedDraws = rigged.surface.keys.length;

  rigged.surface.fail.drawKey = false;
  rigged.connector.answer({ ok: true, data: ada });
  await rigged.clock.advance(every);
  expect(rigged.surface.keys.length).toBe(failedDraws + 1);

  rigged.connector.answer({ ok: true, data: grace });
  await rigged.clock.advance(every);
  expect(rigged.surface.keys.length).toBe(failedDraws + 2);
  expect(rigged.surface.keys.at(-1)?.copy).toBe(copyId);
});
