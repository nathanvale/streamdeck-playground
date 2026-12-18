import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { readPeopleFeed } from "../src/people-feed.ts";
import { testFolder } from "./support/test-folder.ts";

const cli = join(import.meta.dir, "../src/cli.ts");

setDefaultTimeout(30_000);

function invoke(...argv: string[]) {
  const elsewhere = testFolder("people-cwd-");
  try {
    const ran = Bun.spawnSync([process.execPath, "run", cli, ...argv], {
      cwd: elsewhere,
      env: { ...process.env },
      stdout: "pipe",
      stderr: "pipe",
      timeout: 20_000,
    });
    return {
      exitCode: ran.exitCode,
      stdout: ran.stdout.toString(),
      stderr: ran.stderr.toString(),
    };
  } finally {
    rmSync(elsewhere, { recursive: true });
  }
}

function rosterFile(contents: string): { path: string; remove: () => void } {
  const folder = testFolder("people-roster-");
  const path = join(folder, "roster.json");
  writeFileSync(path, contents);
  return { path, remove: () => rmSync(folder, { recursive: true }) };
}

function entry(
  firstName: string,
  nextTime: string | null,
  plan: string | null,
) {
  return {
    firstName,
    plan,
    nextTime,
    noteLink: `obsidian://open?vault=example-vault&file=People%2F${firstName}`,
  };
}

function peopleOf(stdout: string): unknown {
  const envelope: unknown = JSON.parse(stdout);
  return Reflect.get(Reflect.get(Object(envelope), "result"), "data");
}

test("people prints the committed made-up roster as Feed JSON, from any folder", () => {
  const ran = invoke("people", "--json");
  expect({ exitCode: ran.exitCode, stderr: ran.stderr }).toEqual({
    exitCode: 0,
    stderr: "",
  });
  const data: unknown = peopleOf(ran.stdout);
  const firstNames = readPeopleFeed(data)?.people.map(
    (person) => person.firstName,
  );
  expect(firstNames).toEqual([
    "Bea",
    "Dara",
    "Lena",
    "Hana",
    "Ada",
    "Cy",
    "Eli",
    "Jun",
    "Fern",
    "Gus",
    "Ivo",
    "Kit",
  ]);
});

test("people orders the soonest Next time first, then people with no Next time by first name", () => {
  const roster = rosterFile(
    JSON.stringify({
      people: [
        entry("Zed", null, null),
        entry("Bea", "2026-12-08T09:00:00+11:00", "Coffee"),
        entry("Ada", null, "Call"),
        entry("Cy", "2026-12-06T10:30:00+11:00", "Walk"),
      ],
    }),
  );
  try {
    const ran = invoke("people", "--json", "--roster-file", roster.path);
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(0);
    expect(peopleOf(ran.stdout)).toEqual({
      people: [
        {
          firstName: "Cy",
          plan: "Walk",
          when: "Sun 6 Dec, 10:30",
          noteLink: "obsidian://open?vault=example-vault&file=People%2FCy",
        },
        {
          firstName: "Bea",
          plan: "Coffee",
          when: "Tue 8 Dec, 09:00",
          noteLink: "obsidian://open?vault=example-vault&file=People%2FBea",
        },
        {
          firstName: "Ada",
          plan: "Call",
          noteLink: "obsidian://open?vault=example-vault&file=People%2FAda",
        },
        {
          firstName: "Zed",
          noteLink: "obsidian://open?vault=example-vault&file=People%2FZed",
        },
      ],
    });
  } finally {
    roster.remove();
  }
});

test("people shows a Next time in Melbourne time whatever offset the roster gives", () => {
  const roster = rosterFile(
    JSON.stringify({
      people: [entry("Ada", "2026-12-05T23:30:00Z", "Walk")],
    }),
  );
  try {
    const ran = invoke("people", "--json", "--roster-file", roster.path);
    expect(peopleOf(ran.stdout)).toMatchObject({
      people: [{ firstName: "Ada", when: "Sun 6 Dec, 10:30" }],
    });
  } finally {
    roster.remove();
  }
});

test("people refuses a roster file that is missing, naming the repair", () => {
  const ran = invoke(
    "people",
    "--json",
    "--roster-file",
    "/nowhere/roster.json",
  );
  expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
  expect(ran.stderr).toBe("");
  expect(JSON.parse(ran.stdout)).toMatchObject({
    result: {
      commandIdentity: "streamdeck-playground.people",
      causeCode: "DOMAIN_PEOPLE_ROSTER_FILE_MISSING",
      outcome: "refused",
      data: null,
    },
  });
});

test("people refuses a malformed entry and names which one", () => {
  const roster = rosterFile(
    JSON.stringify({
      people: [entry("Ada", null, null), { firstName: "Bea" }],
    }),
  );
  try {
    const ran = invoke("people", "--roster-file", roster.path);
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(ran.stdout).toMatch(/^Diagnostics: \S+\.jsonl\n$/);
    expect(ran.stderr).toContain("DOMAIN_PEOPLE_ROSTER_MALFORMED");
    expect(ran.stderr).toContain("entry 2");
  } finally {
    roster.remove();
  }
});

test("people refuses a roster that is not JSON", () => {
  const roster = rosterFile("not json");
  try {
    const ran = invoke("people", "--roster-file", roster.path);
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(ran.stderr).toContain("DOMAIN_PEOPLE_ROSTER_MALFORMED");
  } finally {
    roster.remove();
  }
});

test.each([
  { firstName: "Ada", noteLink: "https://example.test/note" },
  { firstName: "Ada", noteLink: "obsidian://open?file=Ada", plan: 4 },
])(
  "people refuses invalid Note links and malformed optional fields",
  (person) => {
    const roster = rosterFile(JSON.stringify({ people: [person] }));
    try {
      const ran = invoke("people", "--json", "--roster-file", roster.path);
      expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
      expect(JSON.parse(ran.stdout)).toMatchObject({
        result: { causeCode: "DOMAIN_PEOPLE_ROSTER_MALFORMED" },
      });
    } finally {
      roster.remove();
    }
  },
);

test("people refuses duplicate first names because Current person memory needs a unique name", () => {
  const roster = rosterFile(
    JSON.stringify({
      people: [entry("Ada", null, null), entry("Ada", null, "Walk")],
    }),
  );
  try {
    const ran = invoke("people", "--json", "--roster-file", roster.path);
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
  } finally {
    roster.remove();
  }
});

test("people refuses a roster file containing invalid UTF-8 bytes", () => {
  const folder = testFolder("people-utf8-");
  const path = join(folder, "roster.json");
  const encoder = new TextEncoder();
  const prefix = encoder.encode('{"people":[{"firstName":"Ada","plan":"Walk');
  const suffix = encoder.encode(
    '","nextTime":null,"noteLink":"obsidian://open?vault=example-vault&file=People%2FAda"}]}',
  );
  writeFileSync(path, new Uint8Array([...prefix, 0xff, ...suffix]));
  try {
    const ran = invoke("people", "--json", "--roster-file", path);
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(JSON.parse(ran.stdout)).toMatchObject({
      result: {
        commandIdentity: "streamdeck-playground.people",
        causeCode: "DOMAIN_PEOPLE_ROSTER_MALFORMED",
        outcome: "refused",
        data: null,
      },
    });
  } finally {
    rmSync(folder, { recursive: true });
  }
});

test("people accepts a roster file starting with one UTF-8 byte-order mark", () => {
  const json = JSON.stringify({
    people: [
      entry("Bea", "2026-12-08T09:00:00+11:00", "Coffee"),
      entry("Ada", null, "Call"),
    ],
  });
  const plain = rosterFile(json);
  const bomFolder = testFolder("people-bom-");
  const bomPath = join(bomFolder, "roster.json");
  const encoded = new TextEncoder().encode(json);
  writeFileSync(bomPath, new Uint8Array([0xef, 0xbb, 0xbf, ...encoded]));
  try {
    const plainRan = invoke("people", "--json", "--roster-file", plain.path);
    const bomRan = invoke("people", "--json", "--roster-file", bomPath);
    expect(plainRan.exitCode, `${plainRan.stderr}${plainRan.stdout}`).toBe(0);
    expect(bomRan.exitCode, `${bomRan.stderr}${bomRan.stdout}`).toBe(0);
    expect(peopleOf(bomRan.stdout)).toEqual(peopleOf(plainRan.stdout));
    expect(peopleOf(bomRan.stdout)).toEqual({
      people: [
        {
          firstName: "Bea",
          plan: "Coffee",
          when: "Tue 8 Dec, 09:00",
          noteLink: "obsidian://open?vault=example-vault&file=People%2FBea",
        },
        {
          firstName: "Ada",
          plan: "Call",
          noteLink: "obsidian://open?vault=example-vault&file=People%2FAda",
        },
      ],
    });
  } finally {
    plain.remove();
    rmSync(bomFolder, { recursive: true });
  }
});
