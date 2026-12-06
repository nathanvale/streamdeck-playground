import {
  controlId,
  ignore,
  layoutKey,
  layoutPath,
  openLink,
  rememberByName,
  textStripCard,
  valueOrThrow,
  withStale,
} from "deck-kit";
import type {
  Clicks,
  DialRecipe,
  Intent,
  NamedView,
  NoteLink,
  StripCard,
} from "deck-kit";

export type PeopleDialPerson = {
  readonly firstName: string;
  readonly plan: string;
  readonly when?: string;
  readonly noteLink: NoteLink;
};

export type PeopleDialState = {
  readonly people: ReadonlyArray<PeopleDialPerson>;
};

export const peopleDialId = valueOrThrow(
  controlId("com.example.wikideck.people"),
);

const cardLayout = valueOrThrow(layoutPath("layouts/person-card.json"));
const nameKey = valueOrThrow(layoutKey("name"));
const positionKey = valueOrThrow(layoutKey("position"));
const planKey = valueOrThrow(layoutKey("plan"));
const whenKey = valueOrThrow(layoutKey("when"));

function shownPosition(state: PeopleDialState, view: NamedView): number {
  if (view.kind === "first") return 0;
  return Math.max(
    0,
    state.people.findIndex((person) => person.firstName === view.name),
  );
}

function currentNoteLink(
  state: PeopleDialState,
  view: NamedView,
): NoteLink | undefined {
  return state.people[shownPosition(state, view)]?.noteLink;
}

function stepPerson(
  state: PeopleDialState,
  view: NamedView,
  delta: Clicks,
): Intent<PeopleDialState, NamedView> {
  const count = state.people.length;
  if (count === 0 || delta === 0) return { kind: "none" };
  const position = shownPosition(state, view);
  const next = (((position + (delta % count)) % count) + count) % count;
  const person = state.people[next];
  return person === undefined
    ? { kind: "none" }
    : { kind: "view", next: { kind: "named", name: person.firstName } };
}

function personStripCard(
  name: string,
  position: string,
  plan: string,
  when: string,
): StripCard {
  return textStripCard(cardLayout, [
    [nameKey, name],
    [positionKey, position],
    [planKey, plan],
    [whenKey, when],
  ]);
}

function freshCard(state: PeopleDialState, view: NamedView): StripCard {
  const index = shownPosition(state, view);
  const person = state.people[index];
  if (person === undefined) return personStripCard("No people", "0/0", "", "");
  return personStripCard(
    person.firstName,
    `${String(index + 1)}/${String(state.people.length)}`,
    person.plan,
    person.when ?? "",
  );
}

function markStale(card: StripCard): StripCard {
  const next = new Map(card.values);
  next.set(whenKey, "Offline");
  return { layout: card.layout, values: next };
}

const openCurrent = openLink(currentNoteLink);

export const peopleDial = {
  kind: "dial",
  view: rememberByName("currentPerson"),
  turn: stepPerson,
  pressedTurn: stepPerson,
  press: openCurrent,
  tap: openCurrent,
  longTouch: ignore,
  card: withStale({
    fresh: freshCard,
    unread: personStripCard("No people", "0/0", "", ""),
    offline: personStripCard("People", "0/0", "", "Offline"),
    markStale,
  }),
  hints: {
    turn: "Change Current person",
    press: "Open note",
    touch: "Open note",
    longTouch: "No action",
  },
} as const satisfies DialRecipe<PeopleDialState, NamedView>;
