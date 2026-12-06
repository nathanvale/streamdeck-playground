import { expect, test } from "bun:test";
import {
  layoutKey,
  layoutPath,
  noteLink,
  valueOrThrow,
} from "../../contract/brands.ts";
import {
  ignore,
  noView,
  openLink,
  rememberByName,
  textStripCard,
  withStale,
} from "../../pieces/pieces.ts";

const adaLink = valueOrThrow(noteLink("obsidian://open?file=Ada"));
const testLayout = valueOrThrow(layoutPath("layouts/test.json"));
const titleKey = valueOrThrow(layoutKey("title"));
const barKey = valueOrThrow(layoutKey("bar"));

test("ignore returns a none Intent", () => {
  expect(ignore()).toEqual({ kind: "none" });
});

test("openLink returns an open Intent when a Note link is present and none when absent", () => {
  const open = openLink<{ readonly link: typeof adaLink | undefined }, null>(
    (state) => state.link,
  );
  expect(open({ link: adaLink }, null)).toEqual({
    kind: "open",
    link: adaLink,
  });
  expect(open({ link: undefined }, null)).toEqual({ kind: "none" });
});

test("withStale routes unread, failing, fresh and stale readings to their cards", () => {
  const look = withStale<string, number, string>({
    fresh: (state, view) => `${state}:${String(view)}`,
    unread: "reading",
    offline: "offline",
    markStale: (card) => `${card} (stale)`,
  });

  expect(look({ kind: "unread" }, 1)).toBe("reading");
  expect(look({ kind: "failing" }, 1)).toBe("offline");
  expect(look({ kind: "read", state: "Ada", freshness: "fresh" }, 2)).toBe(
    "Ada:2",
  );
  expect(look({ kind: "read", state: "Ada", freshness: "stale" }, 2)).toBe(
    "Ada:2 (stale)",
  );
});

test("rememberByName parses a saved string name, falls back to first, and saves named views only", () => {
  const view = rememberByName("currentPerson");

  expect(view.panel).toEqual({ kind: "none" });
  expect(view.parse({ currentPerson: "Bea" })).toEqual({
    kind: "named",
    name: "Bea",
  });
  expect(view.parse({ currentPerson: "" })).toEqual({ kind: "first" });
  expect(view.parse({ currentPerson: 42 })).toEqual({ kind: "first" });
  expect(view.parse(null)).toEqual({ kind: "first" });
  expect(view.save({ kind: "named", name: "Bea" })).toEqual({
    currentPerson: "Bea",
  });
  expect(view.save({ kind: "first" })).toEqual({});
});

test("textStripCard builds a StripCard with the given layout and entries", () => {
  const card = textStripCard(testLayout, [
    [titleKey, "Study"],
    [barKey, 65],
  ]);

  expect(card.layout).toBe(testLayout);
  expect([...card.values.entries()]).toEqual([
    [titleKey, "Study"],
    [barKey, 65],
  ]);
});

test("noView ignores saved settings and saves an empty object", () => {
  expect(noView.panel).toEqual({ kind: "none" });
  expect(noView.parse({ anything: true })).toEqual({ kind: "none" });
  expect(noView.parse(null)).toEqual({ kind: "none" });
  expect(noView.save({ kind: "none" })).toEqual({});
});
