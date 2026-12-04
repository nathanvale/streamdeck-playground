import { expect, test } from "bun:test";
import { noteLink, valueOrThrow } from "deck-kit";
import type { NamedView, NoteLink, SharedReading } from "deck-kit";
import { personKey } from "../../plugin/recipes/person-key.ts";
import type {
  Person,
  PersonKeyState,
} from "../../plugin/recipes/person-key.ts";

function personNamed(firstName: string, plan: string): Person {
  return {
    firstName,
    plan,
    noteLink: valueOrThrow(
      noteLink(
        `obsidian://open?vault=example-vault&file=People%2F${firstName}`,
      ),
    ),
  };
}

const bea = personNamed("Bea", "Coffee and catch-up");
const dara = personNamed("Dara", "Plan the trip");
const lena = personNamed("Lena", "A long walk");
const state: PersonKeyState = { people: [bea, dara, lena] };
const first: NamedView = { kind: "first" };

function named(name: string): NamedView {
  return { kind: "named", name };
}

function reading(
  shown: PersonKeyState,
  freshness: "fresh" | "stale" = "fresh",
): SharedReading<PersonKeyState> {
  return { kind: "read", state: shown, freshness };
}

function linkOf(person: Person): { kind: "open"; link: NoteLink } {
  return { kind: "open", link: person.noteLink };
}

function textsOf(card: { readonly image: string }): Array<string> {
  return [...card.image.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map(
    (match) => match[1] ?? "",
  );
}

test("press opens the shown person", () => {
  const rows: ReadonlyArray<readonly [NamedView, Person]> = [
    [first, bea],
    [named("Bea"), bea],
    [named("Dara"), dara],
    [named("Lena"), lena],
  ];

  for (const [view, shown] of rows)
    expect(personKey.press(state, view)).toEqual(linkOf(shown));
});

test("hold moves to the next person and wraps", () => {
  const rows: ReadonlyArray<readonly [NamedView, string]> = [
    [first, "Dara"],
    [named("Bea"), "Dara"],
    [named("Dara"), "Lena"],
    [named("Lena"), "Bea"],
  ];

  for (const [view, next] of rows)
    expect(personKey.hold(state, view)).toEqual({
      kind: "view",
      next: named(next),
    });
});

test("a removed person falls back to the first", () => {
  const gone = named("Ghost");

  expect(personKey.press(state, gone)).toEqual(linkOf(bea));
  expect(personKey.hold(state, gone)).toEqual({
    kind: "view",
    next: named("Dara"),
  });
  expect(textsOf(personKey.card(reading(state), gone))[0]).toBe("Bea");
});

test("a malformed saved view falls back to the first", () => {
  const malformed: ReadonlyArray<unknown> = [
    undefined,
    null,
    "Dara",
    42,
    [],
    {},
    { currentPerson: 7 },
    { currentPerson: "" },
    { currentPerson: null },
  ];

  for (const saved of malformed)
    expect(personKey.view.parse(saved)).toEqual(first);
  expect(personKey.view.parse({ currentPerson: "Dara" })).toEqual(
    named("Dara"),
  );
});

test("a link that is not obsidian: is refused", () => {
  const refused = [
    "https://example.com/People/Bea",
    "http://example.com",
    "file:///example/People/Bea.md",
    "javascript:alert(1)",
    "People/Bea",
    "",
  ];

  for (const link of refused) expect(noteLink(link).ok).toBe(false);
  expect(noteLink("obsidian://open?vault=example-vault&file=Bea").ok).toBe(
    true,
  );
});

test("a Stale card says Offline", () => {
  const fresh = textsOf(personKey.card(reading(state), first));
  const stale = textsOf(personKey.card(reading(state, "stale"), first));

  expect(fresh).not.toContain("Offline");
  expect(stale).toEqual([...fresh, "Offline"]);
});

test("a reading that has never succeeded draws an Offline card with no person", () => {
  const texts = textsOf(personKey.card({ kind: "failing" }, first));

  expect(texts).toEqual(["Person", "Offline"]);
  for (const person of state.people)
    expect(texts).not.toContain(person.firstName);
});

test("the card shows the first name and the plan on a second line", () => {
  expect(textsOf(personKey.card(reading(state), named("Dara")))).toEqual([
    "Dara",
    "Plan the trip",
  ]);
});

test("a long name and plan are shortened and markup is escaped", () => {
  const crowded: PersonKeyState = {
    people: [
      personNamed("Bartholomew", 'Plan <b> & "quotes" for the week ahead'),
    ],
  };

  const [name, plan] = textsOf(personKey.card(reading(crowded), first));

  expect(name).toBe("Bartholo…");
  expect(plan?.endsWith("…")).toBe(true);
  expect(plan).not.toContain("<");
});

test("an empty roster shows No people and does nothing", () => {
  const empty: PersonKeyState = { people: [] };

  expect(personKey.press(empty, first)).toEqual({ kind: "none" });
  expect(personKey.hold(empty, first)).toEqual({ kind: "none" });
  expect(textsOf(personKey.card(reading(empty), first))[0]).toBe("No people");
});

test("the unread card says Reading", () => {
  expect(textsOf(personKey.card({ kind: "unread" }, first))).toEqual([
    "Person",
    "Reading",
  ]);
});

test("a named view saves its name and the first view saves nothing", () => {
  expect(personKey.view.save(named("Dara"))).toEqual({
    currentPerson: "Dara",
  });
  expect(personKey.view.save(first)).toEqual({});
});
