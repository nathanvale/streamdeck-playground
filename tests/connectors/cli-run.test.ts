import { expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { bunCliRun } from "../../plugin/connectors/cli-run.ts";
import { readOutcome } from "../../plugin/connectors/kernel-envelope.ts";
import { testFolder } from "../support/test-folder.ts";

const command = "streamdeck-playground.people";

function cliThatRuns(source: string): string {
  const path = join(testFolder("cli-run-"), "cli.ts");
  writeFileSync(path, source);
  return path;
}

test("a missing CLI is a read with a noAnswer noEnvelope trace", async () => {
  const folder = testFolder("cli-run-");
  const missingBun = join(folder, "no-such-bun");
  const run = bunCliRun(missingBun, join(folder, "cli.ts"));

  const read = readOutcome(await run(["people", "--json"]), command);

  expect(read).toEqual({
    ok: false,
    kind: "unreachable",
    trace: { kind: "noAnswer", why: "noEnvelope" },
  });
});

test("a non-zero exit with empty output is a feed failure with a noAnswer noEnvelope trace", async () => {
  const run = bunCliRun(process.execPath, cliThatRuns("process.exit(3);\n"));

  const read = readOutcome(await run(["people", "--json"]), command);

  expect(read).toEqual({
    ok: false,
    kind: "feed",
    trace: { kind: "noAnswer", why: "noEnvelope" },
  });
});

test("a non-zero exit with output that is not an envelope is a noEnvelope trace", async () => {
  const run = bunCliRun(
    process.execPath,
    cliThatRuns(
      'process.stdout.write("people: roster failed");\nprocess.exit(1);\n',
    ),
  );

  const read = readOutcome(await run(["people", "--json"]), command);

  expect(read.ok ? undefined : read.trace).toEqual({
    kind: "noAnswer",
    why: "noEnvelope",
  });
});
