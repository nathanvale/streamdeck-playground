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
  svgKeyImage,
  textKeyCard,
  textStripCard,
  toggle,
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

test("toggle routes to off when isOn is true and to on when isOn is false", () => {
  type PowerState = { readonly on: boolean; readonly label: string };
  const press = toggle<PowerState, string>(
    (state) => state.on,
    (state, view) => ({
      kind: "send",
      target: { on: false, label: `${state.label}:${view}:off` },
    }),
    (state, view) => ({
      kind: "send",
      target: { on: true, label: `${state.label}:${view}:on` },
    }),
  );

  expect(press({ on: true, label: "Study" }, "v1")).toEqual({
    kind: "send",
    target: { on: false, label: "Study:v1:off" },
  });
  expect(press({ on: false, label: "Study" }, "v2")).toEqual({
    kind: "send",
    target: { on: true, label: "Study:v2:on" },
  });
});

test("svgKeyImage brands valid SVG markup and rejects non-SVG text", () => {
  const valid = '<svg xmlns="http://www.w3.org/2000/svg"></svg>';
  expect(String(svgKeyImage(valid))).toBe(valid);
  expect(() => svgKeyImage("<div>not svg</div>")).toThrow("invalid-svg-markup");
  expect(() => svgKeyImage("")).toThrow("invalid-svg-markup");
});

test("textKeyCard builds an SVG Key card with title, detail, and optional offline mark", () => {
  const plain = textKeyCard({ title: "Study", detail: "65%", mark: "none" });
  expect(plain.image.startsWith("<svg")).toBe(true);
  expect(plain.image.endsWith("</svg>")).toBe(true);
  expect(plain.image).toContain(">Study</text>");
  expect(plain.image).toContain(">65%</text>");
  expect(plain.image).not.toContain(">Offline</text>");

  const offline = textKeyCard({
    title: "Study",
    detail: "65%",
    mark: "offline",
  });
  expect(offline.image).toContain(">Study</text>");
  expect(offline.image).toContain(">65%</text>");
  expect(offline.image).toContain(">Offline</text>");
});

test("property: textKeyCard shortens long text and escapes XML characters for any title and detail", () => {
  const samples = [
    ["A", "B"],
    ["Bartholomew", 'Plan <b> & "quotes" for the week ahead'],
    ["<&>\"'1234567890", "0123456789<&>\"'abcdef"],
    ["123456789", "123456789012345"],
    ["1234567890", "1234567890123456"],
  ] as const;

  for (const [title, detail] of samples) {
    for (const mark of ["none", "offline"] as const) {
      const card = textKeyCard({ title, detail, mark });
      const texts = [...card.image.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map(
        (match) => match[1] ?? "",
      );
      expect(texts.length).toBe(mark === "offline" ? 3 : 2);
      const shownTitle = texts[0] ?? "";
      const shownDetail = texts[1] ?? "";
      expect(shownTitle).not.toContain("<");
      expect(shownDetail).not.toContain("<");
      if (title.length > 9) expect(shownTitle.endsWith("…")).toBe(true);
      if (detail.length > 15) expect(shownDetail.endsWith("…")).toBe(true);
    }
  }
});
