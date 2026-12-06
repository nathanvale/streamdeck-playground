import { expect, test } from "bun:test";
import {
  clicks,
  layoutKey,
  layoutPath,
  noteLink,
  stripCoordinate,
  valueOrThrow,
} from "deck-kit";
import type { DialRecipe, NamedView, SharedReading, StripCard } from "deck-kit";
import { peopleDial as peopleDialValue } from "../../plugin/recipes/people-dial.ts";
import type {
  PeopleDialPerson,
  PeopleDialState,
} from "../../plugin/recipes/people-dial.ts";

const peopleDial: DialRecipe<PeopleDialState, NamedView> = peopleDialValue;

function personNamed(
  firstName: string,
  plan: string,
  when?: string,
): PeopleDialPerson {
  return {
    firstName,
    plan,
    ...(when === undefined ? {} : { when }),
    noteLink: valueOrThrow(
      noteLink(
        `obsidian://open?vault=example-vault&file=People%2F${firstName}`,
      ),
    ),
  };
}

const ada = personNamed("Ada", "Walk", "Sun 6 Dec, 10:30");
const bea = personNamed("Bea", "");
const cy = personNamed("Cy", "Coffee");
const state: PeopleDialState = { people: [ada, bea, cy] };
const first: NamedView = { kind: "first" };
const origin = {
  x: valueOrThrow(stripCoordinate(0)),
  y: valueOrThrow(stripCoordinate(0)),
};

function named(name: string): NamedView {
  return { kind: "named", name };
}

function reading(
  shown: PeopleDialState,
  freshness: "fresh" | "stale" = "fresh",
): SharedReading<PeopleDialState> {
  return { kind: "read", state: shown, freshness };
}

function cardValues(card: StripCard): Record<string, string | number> {
  return Object.fromEntries(card.values.entries());
}

test("card shows name, position, plan and when for the Current person", () => {
  const card = peopleDial.card(reading(state), named("Ada"));
  expect(card.layout).toBe(
    valueOrThrow(layoutPath("layouts/person-card.json")),
  );
  expect(cardValues(card)).toEqual({
    name: "Ada",
    position: "1/3",
    plan: "Walk",
    when: "Sun 6 Dec, 10:30",
  });
});

test.each([-1, 2, 8, -7])(
  "Turn %i wraps by its complete signed Click count",
  (count) => {
    const intent = peopleDial.turn(state, first, valueOrThrow(clicks(count)));
    expect(intent).toEqual({ kind: "view", next: named("Cy") });
  },
);

test("Pressed turn also steps through the People roster and wraps", () => {
  expect(
    peopleDial.pressedTurn(state, named("Cy"), valueOrThrow(clicks(1))),
  ).toEqual({ kind: "view", next: named("Ada") });
});

test("Dial press and Strip tap open the Current person's Note link; Long touch does nothing", () => {
  expect(peopleDial.press(state, named("Bea"))).toEqual({
    kind: "open",
    link: bea.noteLink,
  });
  expect(peopleDial.tap(state, named("Bea"), origin)).toEqual({
    kind: "open",
    link: bea.noteLink,
  });
  expect(peopleDial.longTouch(state, named("Bea"), origin)).toEqual({
    kind: "none",
  });
});

test("card retains the Current person by name after the roster order changes", () => {
  const reordered: PeopleDialState = { people: [cy, ada, bea] };
  expect(cardValues(peopleDial.card(reading(reordered), named("Bea")))).toEqual(
    {
      name: "Bea",
      position: "3/3",
      plan: "",
      when: "",
    },
  );
});

test("Stale card marks when Offline while keeping the Current person; Offline card shows no person", () => {
  expect(
    cardValues(peopleDial.card(reading(state, "stale"), named("Ada"))),
  ).toEqual({
    name: "Ada",
    position: "1/3",
    plan: "Walk",
    when: "Offline",
  });

  const offline = cardValues(
    peopleDial.card({ kind: "failing" }, named("Ada")),
  );
  expect(offline).toEqual({
    name: "People",
    position: "0/0",
    plan: "",
    when: "Offline",
  });
  expect(offline.name).not.toBe("Ada");
});

test("empty roster shows No people and makes turn, press and tap no-ops", () => {
  const empty: PeopleDialState = { people: [] };
  expect(cardValues(peopleDial.card(reading(empty), first))).toEqual({
    name: "No people",
    position: "0/0",
    plan: "",
    when: "",
  });
  expect(peopleDial.turn(empty, first, valueOrThrow(clicks(-5)))).toEqual({
    kind: "none",
  });
  expect(peopleDial.press(empty, first)).toEqual({ kind: "none" });
  expect(peopleDial.tap(empty, first, origin)).toEqual({ kind: "none" });
});

test("view remembers currentPerson by name and Hints describe all four interactions", () => {
  expect(peopleDial.view.parse({ currentPerson: "Cy" })).toEqual(named("Cy"));
  expect(peopleDial.view.parse({})).toEqual(first);
  expect(peopleDial.view.save(named("Cy"))).toEqual({ currentPerson: "Cy" });
  expect(peopleDial.view.save(first)).toEqual({});
  expect(peopleDial.hints).toEqual({
    turn: "Change Current person",
    press: "Open note",
    touch: "Open note",
    longTouch: "No action",
  });
  expect(layoutKey("name").ok).toBe(true);
});
