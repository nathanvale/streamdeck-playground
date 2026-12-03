import type { PeopleFeed } from "../src/people-feed.ts";
import type { Connector } from "./dial-engine.ts";
import { personCard } from "./person-card.ts";
import type { PersonCard } from "./person-card.ts";

export type PeopleState = {
  feed: PeopleFeed;
  currentPerson: string | undefined;
};

type PeopleLog = { count: number } | { errorKind: "feed" | "open" };

type PeopleConnectorPorts = {
  feed: () => Promise<PeopleFeed>;
  open: (link: string) => Promise<void>;
  log: (event: PeopleLog) => void;
};

const layoutPath = "layouts/person-card.json";
const emptyFeed: PeopleFeed = { people: [] };

export function peopleConnector(
  ports: PeopleConnectorPorts,
): Connector<PeopleState, PersonCard> {
  async function press(state: PeopleState): Promise<void> {
    const person = state.feed.people.find(
      (entry) => entry.firstName === state.currentPerson,
    );
    if (!person) return;
    try {
      await ports.open(person.noteLink);
    } catch {
      ports.log({ errorKind: "open" });
    }
  }

  return {
    layout: layoutPath,
    async read(previous, remembered) {
      try {
        const feed = await ports.feed();
        const selected =
          previous === undefined ? remembered : previous.currentPerson;
        const currentPerson = feed.people.some(
          (person) => person.firstName === selected,
        )
          ? selected
          : feed.people[0]?.firstName;
        ports.log({ count: feed.people.length });
        return { feed, currentPerson };
      } catch (error) {
        ports.log({ errorKind: "feed" });
        throw error;
      }
    },
    turn(state, clicks) {
      const count = state.feed.people.length;
      if (count === 0) return undefined;
      const position = Math.max(
        0,
        state.feed.people.findIndex(
          (person) => person.firstName === state.currentPerson,
        ),
      );
      const next = (((position + (clicks % count)) % count) + count) % count;
      return {
        feed: state.feed,
        currentPerson: state.feed.people[next]?.firstName,
      };
    },
    press,
    async tap(state, longTouch) {
      if (!longTouch) await press(state);
    },
    card(state, remembered, stale) {
      return personCard(
        state?.feed ?? emptyFeed,
        state === undefined ? remembered : state.currentPerson,
        stale,
      );
    },
    remember(state) {
      return state.currentPerson;
    },
  };
}
