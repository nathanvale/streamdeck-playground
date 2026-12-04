import { expect, test } from "bun:test";
import { copyOf, holdAfter, idOf, noteOf, press, rig } from "./support/rig.ts";

const copy = copyOf("key-1");
const copyId = idOf("key-1");

test("a key up before the hold time is a Key press", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await press(rigged, copyId, holdAfter - 1);

  expect(rigged.opened).toEqual([noteOf]);
  expect(rigged.surface.saves).toEqual([]);
});

test("a key up at the hold time is a Key hold", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await press(rigged, copyId, holdAfter);

  expect(rigged.opened).toEqual([]);
  expect(rigged.surface.saves).toEqual([{ copy: copyId, saved: { step: 1 } }]);
});

test("a key up without a key down does nothing", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await rigged.core.input(copyId, { kind: "keyUp" });

  expect(rigged.opened).toEqual([]);
  expect(rigged.surface.saves).toEqual([]);
  expect(rigged.surface.signals).toEqual([]);
});
