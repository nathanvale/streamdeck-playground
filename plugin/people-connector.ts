import type { PeopleFeed } from "../src/people-feed.ts";
import type { Connector, ConnectorResult } from "./dial-engine.ts";
import { personCard } from "./person-card.ts";
import type { PersonCard } from "./person-card.ts";

export type PeopleState = {
  readonly feed: PeopleFeed;
  readonly currentPerson: string | undefined;
};

export type PeopleLog =
  | { readonly count: number }
  | { readonly errorKind: "feed" | "open" };

type PeopleConnectorPorts = {
  readonly feed: () => Promise<ConnectorResult<PeopleFeed>>;
  readonly open: (link: string) => Promise<void>;
  readonly log: (event: PeopleLog) => void;
};

const layoutPath = "layouts/person-card.json";
const emptyFeed: PeopleFeed = { people: [] };

export function peopleConnector(
  ports: PeopleConnectorPorts,
): Connector<PeopleState, PersonCard, PeopleFeed> {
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
    fetch: () => ports.feed(),
    merge(current, feed, remembered) {
      const selected =
        current.kind === "unread" ? remembered : current.state.currentPerson;
      const currentPerson = feed.people.some(
        (person) => person.firstName === selected,
      )
        ? selected
        : feed.people[0]?.firstName;
      return { feed, currentPerson };
    },
    onRead(feed) {
      ports.log({ count: feed.people.length });
    },
    onReadFailure() {
      ports.log({ errorKind: "feed" });
    },
    turn(state, delta) {
      const count = state.feed.people.length;
      if (count === 0) return { kind: "unchanged" };
      const position = Math.max(
        0,
        state.feed.people.findIndex(
          (person) => person.firstName === state.currentPerson,
        ),
      );
      const next = (((position + (delta % count)) % count) + count) % count;
      return {
        kind: "changed",
        next: {
          feed: state.feed,
          currentPerson: state.feed.people[next]?.firstName,
        },
      };
    },
    press,
    async tap(state, kind) {
      switch (kind) {
        case "short":
          await press(state);
          return;
        case "long":
          return;
        default: {
          const unexpected: never = kind satisfies never;
          throw new Error(`unexpected-tap:${String(unexpected)}`);
        }
      }
    },
    card(copy, remembered, freshness) {
      switch (copy.kind) {
        case "unread":
          return personCard(emptyFeed, remembered, freshness);
        case "read":
          return personCard(
            copy.state.feed,
            copy.state.currentPerson,
            freshness,
          );
        default: {
          const unexpected: never = copy satisfies never;
          throw new Error(`unexpected-copy:${String(unexpected)}`);
        }
      }
    },
    remember(state) {
      return state.currentPerson;
    },
  };
}
