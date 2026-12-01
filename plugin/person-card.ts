import type { PeopleFeed } from "../src/people-feed.ts";

export type PersonCard = {
  name: string;
  position: string;
  plan: string;
  when: string;
};

export function personCard(
  feed: PeopleFeed,
  currentPerson: string | undefined,
  stale: boolean,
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
    when: stale ? "Offline" : (person?.when ?? ""),
  };
}
