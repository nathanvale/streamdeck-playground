import type { PeopleFeed } from "../src/people-feed.ts";
import type { CardFreshness } from "./dial-engine.ts";

export type PersonCard = {
  readonly name: string;
  readonly position: string;
  readonly plan: string;
  readonly when: string;
};

export function personCard(
  feed: PeopleFeed,
  currentPerson: string | undefined,
  freshness: CardFreshness,
): PersonCard {
  const position = feed.people.findIndex(
    (person) => person.firstName === currentPerson,
  );
  const person = feed.people[position];
  return {
    name: person?.firstName ?? "No people",
    position: person
      ? `${String(position + 1)}/${String(feed.people.length)}`
      : "0/0",
    plan: person?.plan ?? "",
    when: freshness === "stale" ? "Offline" : (person?.when ?? ""),
  };
}
