import { connectorId, milliseconds, noteLink, valueOrThrow } from "deck-kit";
import type { Connector, ConnectorResult } from "deck-kit";
import { readPeopleFeed } from "../../src/people-feed.ts";
import type { PeopleFeed } from "../../src/people-feed.ts";
import type { PersonKeyState, Person } from "../recipes/person-key.ts";
import type { CliRun } from "./cli-run.ts";
import { readOutcome } from "./kernel-envelope.ts";

const command = "streamdeck-playground.people";
const deadlineMilliseconds = "4000";
const refreshMilliseconds = 60000;

function personOf(entry: PeopleFeed["people"][number]): Person | undefined {
  const link = noteLink(entry.noteLink);
  return link.ok
    ? {
        firstName: entry.firstName,
        plan: entry.plan ?? "",
        ...(entry.when === undefined ? {} : { when: entry.when }),
        noteLink: link.value,
      }
    : undefined;
}

function stateOf(feed: PeopleFeed): PersonKeyState | undefined {
  const people = feed.people.map(personOf);
  const readable = people.filter((person) => person !== undefined);
  return readable.length === people.length ? { people: readable } : undefined;
}

export function personKeyConnector(run: CliRun): Connector<PersonKeyState> {
  async function fetch(): Promise<ConnectorResult<PersonKeyState>> {
    const read = readOutcome(
      await run(["people", "--json", "--deadline-ms", deadlineMilliseconds]),
      command,
    );
    if (!read.ok) return read;
    const feed = readPeopleFeed(
      typeof read.data === "object" && read.data !== null
        ? read.data
        : undefined,
    );
    const state = feed === undefined ? undefined : stateOf(feed);
    return state === undefined
      ? { ok: false, kind: "feed", trace: read.trace }
      : { ok: true, data: state };
  }

  return {
    id: valueOrThrow(connectorId("people")),
    read: {
      kind: "poll",
      fetch,
      every: valueOrThrow(milliseconds(refreshMilliseconds)),
    },
    write: { kind: "readOnly" },
    linger: valueOrThrow(milliseconds(0)),
  };
}
