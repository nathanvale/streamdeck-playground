import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { causeCode, diagnosticsKey, valueOrThrow } from "deck-kit";
import {
  readEnvelope,
  readOutcome,
  sendOutcome,
} from "../../plugin/connectors/kernel-envelope.ts";
import type { CliOutcome } from "../../plugin/connectors/kernel-envelope.ts";

const command = "streamdeck-playground.people";

function recordedEnvelope(name: string): string {
  return readFileSync(
    join(import.meta.dir, "envelopes", `${name}.json`),
    "utf8",
  );
}

function exited(name: string): CliOutcome {
  return { kind: "exited", stdout: recordedEnvelope(name) };
}

function unavailableEnvelope(): string {
  const parsed: unknown = JSON.parse(recordedEnvelope("people-recorded"));
  return JSON.stringify({
    ...Object(parsed),
    diagnostics: { status: "unavailable", reason: "made-up reason" },
  });
}

test("an available record parses to a recorded trace whose key is the run id", () => {
  const reading = readEnvelope(recordedEnvelope("people-recorded"));

  expect(reading.kind).toBe("answered");
  expect(
    reading.kind === "answered" ? reading.answer.trace : undefined,
  ).toEqual({
    kind: "recorded",
    causeCode: valueOrThrow(causeCode("SUCCESS_UNCHANGED")),
    diagnostics: valueOrThrow(
      diagnosticsKey("a76e713e-2f70-4910-9c99-d8323c209c9f.jsonl"),
    ),
  });
});

test("an envelope with no diagnostics object parses to unrecorded beforeHandler", () => {
  const reading = readEnvelope(recordedEnvelope("people-usage-refused"));

  expect(
    reading.kind === "answered" ? reading.answer.trace : undefined,
  ).toEqual({
    kind: "unrecorded",
    causeCode: valueOrThrow(causeCode("USAGE_INVALID_INVOCATION")),
    why: "beforeHandler",
  });
});

test("available with file null parses to unrecorded noFile", () => {
  const reading = readEnvelope(recordedEnvelope("people-no-file"));

  expect(
    reading.kind === "answered" ? reading.answer.trace : undefined,
  ).toEqual({
    kind: "unrecorded",
    causeCode: valueOrThrow(causeCode("SUCCESS_UNCHANGED")),
    why: "noFile",
  });
});

test("unavailable parses to unrecorded unavailable", () => {
  const reading = readEnvelope(unavailableEnvelope());

  expect(
    reading.kind === "answered" ? reading.answer.trace : undefined,
  ).toEqual({
    kind: "unrecorded",
    causeCode: valueOrThrow(causeCode("SUCCESS_UNCHANGED")),
    why: "unavailable",
  });
});

test("a DOMAIN_DEADLINE read parses to a deadline failure with its recorded trace", () => {
  const read = readOutcome(exited("people-deadline-recorded"), command);

  expect(read).toEqual({
    ok: false,
    kind: "deadline",
    trace: {
      kind: "recorded",
      causeCode: valueOrThrow(causeCode("DOMAIN_DEADLINE_UNCHANGED")),
      diagnostics: valueOrThrow(
        diagnosticsKey("f985601c-0ea9-49f3-a506-c914946c90ea.jsonl"),
      ),
    },
  });
});

test("output that is not one envelope parses to noAnswer noEnvelope", () => {
  const notEnvelopes = [
    "",
    "people: roster loaded",
    "[]",
    "{}",
    `${recordedEnvelope("people-recorded")}\n{}`,
    '{"result":{"outcome":"success"}}',
    '{"result":{"causeCode":"not a cause","commandIdentity":"x","outcome":"success"}}',
  ];

  for (const stdout of notEnvelopes)
    expect(readEnvelope(stdout)).toEqual({
      kind: "noAnswer",
      trace: { kind: "noAnswer", why: "noEnvelope" },
    });
});

test("a successful read returns its data and recorded trace", () => {
  const read = readOutcome(exited("people-recorded"), command);

  expect(read.ok).toBe(true);
  expect(read.ok ? Object(read.data) : undefined).toHaveProperty("people");
  expect(read.trace.kind).toBe("recorded");
});

test("a refused read is a feed failure with its recorded trace", () => {
  const read = readOutcome(exited("people-refused-recorded"), command);

  expect(read).toEqual({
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

test("a successful envelope for another command is a feed failure", () => {
  const read = readOutcome(
    exited("people-recorded"),
    "streamdeck-playground.light",
  );

  expect(read.ok).toBe(false);
  expect(read.ok ? undefined : read.kind).toBe("feed");
});

test("output that is not an envelope is a feed failure with a noAnswer noEnvelope trace", () => {
  const read = readOutcome({ kind: "exited", stdout: "garbage" }, command);

  expect(read).toEqual({
    ok: false,
    kind: "feed",
    trace: { kind: "noAnswer", why: "noEnvelope" },
  });
});

test("a process killed by its backstop is an unreachable read with a noAnswer timeout trace", () => {
  expect(readOutcome({ kind: "killed" }, command)).toEqual({
    ok: false,
    kind: "unreachable",
    trace: { kind: "noAnswer", why: "timeout" },
  });
});

test("output over the size cap is a feed failure with a noAnswer noEnvelope trace", () => {
  expect(readOutcome({ kind: "oversized" }, command)).toEqual({
    ok: false,
    kind: "feed",
    trace: { kind: "noAnswer", why: "noEnvelope" },
  });
});

test("a process that fails to start is an unreachable read with a noAnswer noEnvelope trace", () => {
  expect(readOutcome({ kind: "failedToStart" }, command)).toEqual({
    ok: false,
    kind: "unreachable",
    trace: { kind: "noAnswer", why: "noEnvelope" },
  });
});

const lightSetCommand = "streamdeck-playground.light-set";

function withTransactionState(
  name: string,
  transactionState: string,
  causeOverride?: string,
): CliOutcome {
  const parsed: unknown = JSON.parse(recordedEnvelope(name));
  const result: unknown =
    typeof parsed === "object" && parsed !== null
      ? Reflect.get(parsed, "result")
      : undefined;
  const nextResult: Record<string, unknown> = {
    ...(typeof result === "object" && result !== null ? result : {}),
    transactionState,
    ...(causeOverride === undefined ? {} : { causeCode: causeOverride }),
  };
  const nextEnvelope: Record<string, unknown> = {
    ...(typeof parsed === "object" && parsed !== null ? parsed : {}),
    result: nextResult,
  };
  return {
    kind: "exited",
    stdout: JSON.stringify(nextEnvelope),
  };
}

test("a deadline with transactionState unchanged is a refused send", () => {
  const sent = sendOutcome(
    exited("light-set-deadline-refused"),
    lightSetCommand,
  );

  expect(sent).toEqual({
    kind: "refused",
    failureKind: "deadline",
    trace: {
      kind: "unrecorded",
      causeCode: valueOrThrow(causeCode("DOMAIN_DEADLINE_BEFORE_START")),
      why: "beforeHandler",
    },
  });
});

test("a deadline with transactionState completed, partial or unknown is an unknown send that reads again", () => {
  const unknown = sendOutcome(
    exited("light-set-deadline-recorded"),
    lightSetCommand,
  );
  expect(unknown.kind).toBe("unknown");
  expect(unknown.trace.kind).toBe("recorded");

  for (const state of ["completed", "partially-completed", "unknown"]) {
    const sent = sendOutcome(
      withTransactionState(
        "light-set-deadline-recorded",
        state,
        "DOMAIN_DEADLINE_UNCHANGED",
      ),
      lightSetCommand,
    );
    expect(sent.kind).toBe("unknown");
  }
});

const acSetCommand = "streamdeck-playground.ac-set";

test("recorded ac set envelopes map completed to landed, unchanged deadline to refused, and unknown deadline to unknown", () => {
  const landed = sendOutcome(exited("ac-set-recorded"), acSetCommand);
  expect(landed.kind).toBe("landed");
  expect(landed.trace.kind).toBe("recorded");

  const refused = sendOutcome(exited("ac-set-deadline-refused"), acSetCommand);
  expect(refused).toEqual({
    kind: "refused",
    failureKind: "deadline",
    trace: {
      kind: "unrecorded",
      causeCode: valueOrThrow(causeCode("DOMAIN_DEADLINE_BEFORE_START")),
      why: "beforeHandler",
    },
  });

  const unknown = sendOutcome(exited("ac-set-deadline-recorded"), acSetCommand);
  expect(unknown.kind).toBe("unknown");
  expect(unknown.trace.kind).toBe("recorded");
});
