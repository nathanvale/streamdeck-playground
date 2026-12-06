import { expect, test } from "bun:test";
import { layoutKey, layoutPath, valueOrThrow } from "../contract/brands.ts";
import type { DialRecipe, SharedReading, StripCard } from "../index.ts";
import { deckCore, plug } from "../index.ts";
import {
  ada,
  copyOf,
  every,
  grace,
  idOf,
  keyId,
  rig,
  settle,
} from "./support/rig.ts";
import type { Roster } from "./support/rig.ts";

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

const testLayout = valueOrThrow(layoutPath("layouts/test.json"));
const nameKey = valueOrThrow(layoutKey("name"));

function stripOf(reading: SharedReading<Roster>): StripCard {
  const label =
    reading.kind === "unread"
      ? "Reading"
      : reading.kind === "failing"
        ? "Offline"
        : reading.state.name;
  return {
    layout: testLayout,
    values: new Map<typeof nameKey, string | number>([[nameKey, label]]),
  };
}

const stripDialRecipe: DialRecipe<Roster, { readonly kind: "none" }> = {
  kind: "dial",
  view: {
    parse: () => ({ kind: "none" }),
    save: () => ({}),
    panel: { kind: "none" },
  },
  turn: () => ({ kind: "none" }),
  pressedTurn: () => ({ kind: "none" }),
  press: () => ({ kind: "none" }),
  tap: () => ({ kind: "none" }),
  longTouch: () => ({ kind: "none" }),
  card: (reading) => stripOf(reading),
  hints: { turn: "", press: "", touch: "", longTouch: "" },
};

test("an unchanged strip card is not drawn again", async () => {
  const rigged = rig();
  const core = deckCore(rigged.ports, rigged.timing, [
    plug(keyId, rigged.connector.connector, stripDialRecipe),
  ]);
  rigged.connector.answer({ ok: true, data: ada });
  await core.appear(copy);
  const drawn = rigged.surface.strips.length;

  rigged.connector.answer({ ok: true, data: ada });
  await rigged.clock.advance(every);

  expect(rigged.connector.fetches()).toBe(2);
  expect(rigged.surface.strips.length).toBe(drawn);
  core.stop();
});

test("a failed strip draw logs display and the next change draws", async () => {
  const rigged = rig();
  rigged.surface.fail.drawStrip = true;
  const core = deckCore(rigged.ports, rigged.timing, [
    plug(keyId, rigged.connector.connector, stripDialRecipe),
  ]);
  rigged.connector.answer({ ok: true, data: ada });
  await core.appear(copy);

  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: copy.control,
    failed: "display",
  });
  const failedDraws = rigged.surface.strips.length;

  rigged.surface.fail.drawStrip = false;
  rigged.connector.answer({ ok: true, data: ada });
  await rigged.clock.advance(every);
  expect(rigged.surface.strips.length).toBe(failedDraws + 1);

  rigged.connector.answer({ ok: true, data: grace });
  await rigged.clock.advance(every);
  expect(rigged.surface.strips.length).toBe(failedDraws + 2);
  expect(rigged.surface.strips.at(-1)?.copy).toBe(copyId);
  core.stop();
});
