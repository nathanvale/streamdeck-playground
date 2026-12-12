import { expect, test } from "bun:test";
import {
  causeCode,
  connectorId,
  controlId,
  diagnosticsKey,
  logTime,
  milliseconds,
  parseDeckLogLine,
  valueOrThrow,
} from "../index.ts";
import type {
  CallTrace,
  ConnectorFailureKind,
  DeckLog,
  DeckLogLine,
} from "../index.ts";
import { formatDeckLogLine } from "../core/deck-log-line.ts";
import { seeded } from "./support/random.ts";
import type { Random } from "./support/random.ts";

function sdkLine(
  line: DeckLogLine,
  sdkTime = "2026-12-04T03:04:05.678Z",
): string {
  return `${sdkTime} ${"INFO".padEnd(5)} deck: ${formatDeckLogLine(line)}`;
}

function lineOf(entry: DeckLog): DeckLogLine {
  return { at: valueOrThrow(logTime("2026-12-04T03:04:05.000Z")), entry };
}

const failureKinds: ReadonlyArray<ConnectorFailureKind> = [
  "feed",
  "setting",
  "token",
  "unreachable",
  "deadline",
  "refused",
];

function traceFrom(random: Random): CallTrace {
  const code = valueOrThrow(
    causeCode(
      random.pick([
        "SUCCESS_UNCHANGED",
        "DOMAIN_DEADLINE_UNCHANGED",
        "USAGE_INVALID_INVOCATION",
      ]),
    ),
  );
  switch (random.below(3)) {
    case 0:
      return {
        kind: "recorded",
        causeCode: code,
        diagnostics: valueOrThrow(
          diagnosticsKey(`/state/run-${String(random.below(100000))}.jsonl`),
        ),
      };
    case 1:
      return {
        kind: "unrecorded",
        causeCode: code,
        why: random.pick(["beforeHandler", "noFile", "unavailable"] as const),
      };
    default:
      return {
        kind: "noAnswer",
        why: random.pick(["timeout", "noEnvelope", "rejected"] as const),
      };
  }
}

function entryFrom(random: Random): DeckLog {
  const connector = valueOrThrow(
    connectorId(`connector-${String(random.below(50))}`),
  );
  const control = valueOrThrow(
    controlId(`control-${String(random.below(50))}`),
  );
  const took = valueOrThrow(milliseconds(random.below(5000)));
  const failureKind = random.pick(failureKinds);
  const trace = traceFrom(random);
  const entries: ReadonlyArray<DeckLog> = [
    { kind: "readLanded", connector, took },
    { kind: "readFailed", connector, took, failureKind, trace },
    { kind: "sendLanded", connector, control, took },
    { kind: "sendRefused", connector, control, took, failureKind, trace },
    { kind: "sendUnknown", connector, control, took, trace },
    { kind: "wentStale", connector },
    { kind: "wentFresh", connector },
    {
      kind: "surfaceFailed",
      control,
      failed: random.pick(["display", "save", "open", "jump"] as const),
    },
    { kind: "unknownControl", control },
    {
      kind: "eventIgnored",
      event: random.pick([
        "systemWoke",
        "deviceConnected",
        "deviceDisconnected",
      ] as const),
    },
    {
      kind: "caught",
      where: random.pick(["schedule", "appear", "input"] as const),
    },
  ];
  return random.pick(entries);
}

test("a Deck log line round-trips through the SDK prefix", () => {
  const sent = lineOf({
    kind: "readFailed",
    connector: valueOrThrow(connectorId("people")),
    took: valueOrThrow(milliseconds(120)),
    failureKind: "deadline",
    trace: {
      kind: "recorded",
      causeCode: valueOrThrow(causeCode("DOMAIN_DEADLINE_UNCHANGED")),
      diagnostics: valueOrThrow(diagnosticsKey("/state/run-0001.jsonl")),
    },
  });

  const received = parseDeckLogLine(sdkLine(sent));

  expect(received).toEqual({ ok: true, value: sent });
});

function failedEntries(failureKind: ConnectorFailureKind): DeckLog[] {
  const connector = valueOrThrow(connectorId("people"));
  const took = valueOrThrow(milliseconds(120));
  const trace: CallTrace = { kind: "noAnswer", why: "timeout" };
  return [
    { kind: "readFailed", connector, took, failureKind, trace },
    {
      kind: "sendRefused",
      connector,
      control: valueOrThrow(controlId("light")),
      took,
      failureKind,
      trace,
    },
  ];
}

test("a written Deck log line carries failureKind and never errorKind", () => {
  for (const entry of failedEntries("deadline")) {
    const written = formatDeckLogLine(lineOf(entry));

    expect(written).toContain('"failureKind":"deadline"');
    expect(written).not.toContain("errorKind");
  }
});

test("an old Deck log line with errorKind reads back with its failure kind", () => {
  for (const failureKind of failureKinds)
    for (const entry of failedEntries(failureKind)) {
      const sent = lineOf(entry);
      const old = formatDeckLogLine(sent).replace(
        '"failureKind"',
        '"errorKind"',
      );

      expect(parseDeckLogLine(old)).toEqual({ ok: true, value: sent });
    }
});

test("an old Deck log line with an unknown errorKind is invalid", () => {
  for (const entry of failedEntries("deadline")) {
    const old = formatDeckLogLine(lineOf(entry)).replace(
      '"failureKind":"deadline"',
      '"errorKind":"sideways"',
    );

    expect(parseDeckLogLine(old)).toEqual({
      ok: false,
      why: "invalid-deck-log",
    });
  }
});

test("when a line carries both fields, failureKind wins over errorKind", () => {
  for (const entry of failedEntries("deadline")) {
    const sent = lineOf(entry);
    const both = formatDeckLogLine(sent).replace(
      '"failureKind":"deadline"',
      '"errorKind":"token","failureKind":"deadline"',
    );
    const badCurrent = formatDeckLogLine(sent).replace(
      '"failureKind":"deadline"',
      '"errorKind":"deadline","failureKind":"sideways"',
    );

    expect(parseDeckLogLine(both)).toEqual({ ok: true, value: sent });
    expect(parseDeckLogLine(badCurrent)).toEqual({
      ok: false,
      why: "invalid-deck-log",
    });
  }
});

test("every kind of Deck log entry round-trips through the SDK prefix", () => {
  const seen = new Set<string>();
  for (let seed = 1; seed <= 400; seed += 1) {
    const sent = lineOf(entryFrom(seeded(seed)));
    seen.add(sent.entry.kind);

    expect(parseDeckLogLine(sdkLine(sent))).toEqual({ ok: true, value: sent });
  }

  expect(seen.size).toBe(11);
});

test("a line without the marker is not a Deck log", () => {
  expect(
    parseDeckLogLine('2026-12-04T03:04:05.678Z INFO  people: {"count":3}'),
  ).toEqual({ ok: false, why: "not-deck-log" });
});

test("a line with the marker and a broken payload is an invalid Deck log", () => {
  expect(
    parseDeckLogLine(
      "2026-12-04T03:04:05.678Z INFO  deck: deck-log/1 {not json",
    ),
  ).toEqual({ ok: false, why: "invalid-deck-log" });
});

test("a Deck log with an unknown kind, a bad time or a bad field is invalid", () => {
  const good = JSON.stringify(
    lineOf({
      kind: "wentStale",
      connector: valueOrThrow(connectorId("people")),
    }),
  );
  const broken = [
    good.replace("wentStale", "wentSideways"),
    good.replace("2026-12-04T03:04:05.000Z", "yesterday"),
    good.replace('"people"', "7"),
    '{"at":"2026-12-04T03:04:05.000Z"}',
  ];

  for (const payload of broken)
    expect(parseDeckLogLine(`deck: deck-log/1 ${payload}`)).toEqual({
      ok: false,
      why: "invalid-deck-log",
    });
});
