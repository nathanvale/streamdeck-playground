export type PersonEntry = {
  firstName: string;
  plan?: string;
  when?: string;
  noteLink: string;
};
export type PeopleFeed = { people: PersonEntry[] };

export function noteLink(value: unknown): string | undefined {
  if (typeof value !== "string") return undefined;
  try {
    return new URL(value).protocol === "obsidian:" ? value : undefined;
  } catch {
    return undefined;
  }
}

function textField(source: object, name: string): string | undefined {
  const value: unknown = Reflect.get(source, name);
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

function readPersonEntry(value: unknown): PersonEntry | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const firstName = textField(value, "firstName");
  const link = noteLink(Reflect.get(value, "noteLink"));
  const plan = textField(value, "plan");
  const when = textField(value, "when");
  if (firstName === undefined || link === undefined) return undefined;
  if (Reflect.get(value, "plan") !== undefined && plan === undefined)
    return undefined;
  if (Reflect.get(value, "when") !== undefined && when === undefined)
    return undefined;
  return {
    firstName,
    noteLink: link,
    ...(plan === undefined ? {} : { plan }),
    ...(when === undefined ? {} : { when }),
  };
}

export function readPeopleFeed(value: unknown): PeopleFeed | undefined {
  if (typeof value !== "object" || value === null) return undefined;
  const list: unknown = Reflect.get(value, "people");
  if (!Array.isArray(list)) return undefined;
  const people: PersonEntry[] = [];
  const names = new Set<string>();
  for (const item of list) {
    const person = readPersonEntry(item);
    if (person === undefined || names.has(person.firstName)) return undefined;
    names.add(person.firstName);
    people.push(person);
  }
  return { people };
}
