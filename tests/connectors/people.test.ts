import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import {
  causeCode,
  connectorId,
  diagnosticsKey,
  milliseconds,
  noteLink,
  valueOrThrow,
} from "deck-kit";
import { personKeyConnector } from "../../plugin/connectors/people.ts";
import type { CliRun } from "../../plugin/connectors/cli-run.ts";

function stdoutOf(name: string): string {
  return readFileSync(
    join(import.meta.dir, "envelopes", `${name}.json`),
    "utf8",
  );
}

function runWith(
  stdout: string,
  asked: Array<ReadonlyArray<string>> = [],
): CliRun {
  return (args) => {
    asked.push(args);
    return Promise.resolve({ kind: "exited", stdout });
  };
}

async function fetchOf(
  run: CliRun,
): ReturnType<ReturnType<typeof personKeyConnector>["read"]["fetch"]> {
  return await personKeyConnector(run).read.fetch();
}

test("the People Connector asks for people with a 4000 millisecond deadline", async () => {
  const asked: Array<ReadonlyArray<string>> = [];

  await fetchOf(runWith(stdoutOf("people-recorded"), asked));

  expect(asked).toEqual([["people", "--json", "--deadline-ms", "4000"]]);
});

test("a recorded people envelope becomes the Person key state", async () => {
  const result = await fetchOf(runWith(stdoutOf("people-recorded")));

  expect(result.ok).toBe(true);
  const people = result.ok ? result.data.people : [];
  expect(people.length).toBeGreaterThan(1);
  expect(people[0]).toEqual({
    firstName: "Bea",
    plan: "Coffee and catch-up",
    when: "Wed 2 Dec, 08:30",
    noteLink: valueOrThrow(
      noteLink("obsidian://open?vault=example-vault&file=People%2FBea"),
    ),
  });
});

test("a roster entry with a bad Note link makes the read a feed failure", async () => {
  const stdout = stdoutOf("people-recorded").replace(
    "obsidian://open?vault=example-vault&file=People%2FBea",
    "https://example.com/Bea",
  );

  const result = await fetchOf(runWith(stdout));

  expect(result.ok).toBe(false);
  expect(result.ok ? undefined : result.kind).toBe("feed");
});

test("a refused People read fails with the kernel's recorded trace", async () => {
  const result = await fetchOf(runWith(stdoutOf("people-refused-recorded")));

  expect(result).toEqual({
    ok: false,
    kind: "feed",
    trace: {
      kind: "recorded",
      causeCode: valueOrThrow(causeCode("DOMAIN_PEOPLE_ROSTER_FILE_MISSING")),
      diagnostics: valueOrThrow(
        diagnosticsKey("1ba4d394-6f04-48de-9b56-f193892fa49d.jsonl"),
      ),
    },
  });
});

test("the People Connector polls every 60 seconds and only reads", () => {
  const connector = personKeyConnector(runWith(""));

  expect(connector.id).toBe(valueOrThrow(connectorId("people")));
  expect(connector.read.kind).toBe("poll");
  expect(connector.read.kind === "poll" ? connector.read.every : 0).toEqual(
    valueOrThrow(milliseconds(60000)),
  );
  expect(connector.write).toEqual({ kind: "readOnly" });
  expect(connector.linger).toEqual(valueOrThrow(milliseconds(0)));
});
