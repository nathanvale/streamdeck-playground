import { noteLink } from "./people-feed.ts";
import type { PeopleFeed, PersonEntry } from "./people-feed.ts";

type RosterEntry = {
  firstName: string;
  plan: string | null;
  nextTime: string | null;
  noteLink: string;
};

type RosterReading =
  | { kind: "read"; feed: PeopleFeed }
  | { kind: "malformed"; reason: string };

const offsetTime =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:\d{2})$/;

const melbourneParts = new Intl.DateTimeFormat("en-US", {
  timeZone: "Australia/Melbourne",
  weekday: "short",
  day: "numeric",
  month: "short",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

function whenText(instant: number): string {
  const parts = new Map(
    melbourneParts
      .formatToParts(instant)
      .map((part) => [part.type, part.value]),
  );
  return `${parts.get("weekday") ?? ""} ${parts.get("day") ?? ""} ${parts.get("month") ?? ""}, ${parts.get("hour") ?? ""}:${parts.get("minute") ?? ""}`;
}

function optionalText(source: object, name: string): string | null | undefined {
  const value: unknown = Reflect.get(source, name);
  if (value === undefined || value === null) return null;
  return typeof value === "string" && value !== "" ? value : undefined;
}

function readEntry(value: unknown): RosterEntry | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const firstName: unknown = Reflect.get(value, "firstName");
  const link = noteLink(Reflect.get(value, "noteLink"));
  const plan = optionalText(value, "plan");
  const nextTime = optionalText(value, "nextTime");
  if (typeof firstName !== "string" || firstName.trim() === "")
    return undefined;
  if (link === undefined) return undefined;
  if (plan === undefined || nextTime === undefined) return undefined;
  if (nextTime !== null && !offsetTime.test(nextTime)) return undefined;
  if (nextTime !== null && Number.isNaN(Date.parse(nextTime))) return undefined;
  return { firstName, plan, nextTime, noteLink: link };
}

function before(a: RosterEntry, b: RosterEntry): number {
  if (a.nextTime !== null && b.nextTime !== null) {
    const gap = Date.parse(a.nextTime) - Date.parse(b.nextTime);
    if (gap !== 0) return gap;
  }
  if (a.nextTime !== null && b.nextTime === null) return -1;
  if (a.nextTime === null && b.nextTime !== null) return 1;
  if (a.firstName < b.firstName) return -1;
  return a.firstName > b.firstName ? 1 : 0;
}

function personFrom(entry: RosterEntry): PersonEntry {
  return {
    firstName: entry.firstName,
    ...(entry.plan === null ? {} : { plan: entry.plan }),
    ...(entry.nextTime === null
      ? {}
      : { when: whenText(Date.parse(entry.nextTime)) }),
    noteLink: entry.noteLink,
  };
}

export function readRoster(text: string): RosterReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return { kind: "malformed", reason: "The roster file is not JSON." };
    }
    throw error;
  }
  const list: unknown =
    typeof parsed === "object" && parsed !== null
      ? Reflect.get(parsed, "people")
      : undefined;
  if (!Array.isArray(list))
    return {
      kind: "malformed",
      reason: 'The roster file has no "people" list.',
    };
  const entries: RosterEntry[] = [];
  const names = new Set<string>();
  for (const [index, item] of list.entries()) {
    const entry = readEntry(item);
    if (entry === undefined || names.has(entry.firstName))
      return {
        kind: "malformed",
        reason: `Roster entry ${String(index + 1)} needs a unique firstName, an obsidian Note link, and valid optional plan and nextTime fields.`,
      };
    names.add(entry.firstName);
    entries.push(entry);
  }
  return {
    kind: "read",
    feed: { people: entries.sort(before).map(personFrom) },
  };
}
