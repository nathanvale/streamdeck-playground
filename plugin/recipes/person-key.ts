import {
  controlId,
  openLink,
  rememberByName,
  svgKeyImage,
  textKeyCard,
  valueOrThrow,
  withStale,
} from "deck-kit";
import type { Intent, KeyCard, KeyRecipe, NamedView, NoteLink } from "deck-kit";

export type Person = {
  readonly firstName: string;
  readonly plan: string;
  readonly when?: string;
  readonly noteLink: NoteLink;
};

export type PersonKeyState = { readonly people: ReadonlyArray<Person> };
export type PersonView = NamedView;
type PersonIntent = Intent<PersonKeyState, PersonView>;

export const personKeyId = valueOrThrow(
  controlId("com.example.wikideck.person-key"),
);

const offlineMark =
  '<text x="72" y="124" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="16" fill="#f0b429">Offline</text>';

function shownPosition(state: PersonKeyState, view: PersonView): number {
  if (view.kind === "first") return 0;
  return Math.max(
    0,
    state.people.findIndex((person) => person.firstName === view.name),
  );
}

function holdToNextPerson(
  state: PersonKeyState,
  view: PersonView,
): PersonIntent {
  const next =
    state.people[(shownPosition(state, view) + 1) % state.people.length];
  return next === undefined
    ? { kind: "none" }
    : { kind: "view", next: { kind: "named", name: next.firstName } };
}

function markStale(card: KeyCard): KeyCard {
  return {
    image: svgKeyImage(card.image.replace("</svg>", `${offlineMark}</svg>`)),
  };
}

export const personKey = {
  kind: "key",
  view: rememberByName("currentPerson"),
  press: openLink(
    (state: PersonKeyState, view: PersonView) =>
      state.people[shownPosition(state, view)]?.noteLink,
  ),
  hold: holdToNextPerson,
  card: withStale({
    fresh: (state: PersonKeyState, view: PersonView) => {
      const person = state.people[shownPosition(state, view)];
      return textKeyCard({
        title: person?.firstName ?? "No people",
        detail: person?.plan ?? "",
        mark: "none",
      });
    },
    unread: textKeyCard({ title: "Person", detail: "Reading", mark: "none" }),
    offline: textKeyCard({ title: "Person", detail: "Offline", mark: "none" }),
    markStale,
  }),
} as const satisfies KeyRecipe<PersonKeyState, PersonView>;
