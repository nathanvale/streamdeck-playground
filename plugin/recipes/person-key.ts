import { controlId, svgMarkup, valueOrThrow } from "deck-kit";
import type {
  Intent,
  KeyCard,
  KeyRecipe,
  NamedView,
  NoteLink,
  SharedReading,
  ViewSlot,
} from "deck-kit";

export type Person = {
  readonly firstName: string;
  readonly plan: string;
  readonly noteLink: NoteLink;
};

export type PersonKeyState = { readonly people: ReadonlyArray<Person> };
export type PersonView = NamedView;
type PersonIntent = Intent<PersonKeyState, PersonView>;

export const personKeyId = valueOrThrow(
  controlId("com.example.wikideck.person-key"),
);

const savedNameKey = "currentPerson";
const nameLimit = 9;
const planLimit = 15;
const background = "#1f2933";

function savedName(saved: unknown): string | undefined {
  if (typeof saved !== "object" || saved === null) return undefined;
  const name: unknown = Object.hasOwn(saved, savedNameKey)
    ? Reflect.get(saved, savedNameKey)
    : undefined;
  return typeof name === "string" && name !== "" ? name : undefined;
}

const personView: ViewSlot<PersonView> = {
  parse: (saved) => {
    const name = savedName(saved);
    return name === undefined ? { kind: "first" } : { kind: "named", name };
  },
  save: (view) => (view.kind === "named" ? { [savedNameKey]: view.name } : {}),
  panel: { kind: "none" },
};

function shownPosition(state: PersonKeyState, view: PersonView): number {
  if (view.kind === "first") return 0;
  return Math.max(
    0,
    state.people.findIndex((person) => person.firstName === view.name),
  );
}

function currentLink(state: PersonKeyState, view: PersonView): PersonIntent {
  const person = state.people[shownPosition(state, view)];
  return person === undefined
    ? { kind: "none" }
    : { kind: "open", link: person.noteLink };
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

function fit(text: string, limit: number): string {
  return text.length <= limit ? text : `${text.slice(0, limit - 1)}…`;
}

function escaped(text: string): string {
  return text
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function line(text: string, y: number, size: number, fill: string): string {
  return `<text x="72" y="${String(y)}" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="${String(size)}" fill="${fill}">${escaped(text)}</text>`;
}

function keyCard(title: string, detail: string, offline: boolean): KeyCard {
  const markup = [
    `<svg xmlns="http://www.w3.org/2000/svg" width="144" height="144" viewBox="0 0 144 144">`,
    `<rect width="144" height="144" fill="${background}"/>`,
    line(fit(title, nameLimit), 62, 28, "#ffffff"),
    line(fit(detail, planLimit), 92, 16, "#cbd2d9"),
    offline ? line("Offline", 124, 16, "#f0b429") : "",
    `</svg>`,
  ].join("");
  return { image: valueOrThrow(svgMarkup(markup)) };
}

function personKeyCard(
  reading: SharedReading<PersonKeyState>,
  view: PersonView,
): KeyCard {
  if (reading.kind === "unread") return keyCard("Person", "Reading", false);
  const person = reading.state.people[shownPosition(reading.state, view)];
  return keyCard(
    person?.firstName ?? "No people",
    person?.plan ?? "",
    reading.freshness === "stale",
  );
}

export const personKey = {
  kind: "key",
  view: personView,
  press: currentLink,
  hold: holdToNextPerson,
  card: personKeyCard,
} as const satisfies KeyRecipe<PersonKeyState, PersonView>;
