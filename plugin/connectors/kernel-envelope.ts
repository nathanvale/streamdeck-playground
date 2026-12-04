import { causeCode, diagnosticsKey, fieldOf } from "deck-kit";
import type { CallTrace, CauseCode, ConnectorErrorKind } from "deck-kit";

type AnsweredTrace = Exclude<CallTrace, { kind: "noAnswer" }>;
type NoAnswerTrace = Extract<CallTrace, { kind: "noAnswer" }>;

export type CliOutcome =
  | { readonly kind: "exited"; readonly stdout: string }
  | { readonly kind: "killed" }
  | { readonly kind: "oversized" }
  | { readonly kind: "failedToStart" };

type EnvelopeAnswer = {
  readonly causeCode: CauseCode;
  readonly commandIdentity: string;
  readonly outcome: string;
  readonly data: unknown;
  readonly trace: AnsweredTrace;
};

type EnvelopeReading =
  | { readonly kind: "answered"; readonly answer: EnvelopeAnswer }
  | { readonly kind: "noAnswer"; readonly trace: NoAnswerTrace };

export type EnvelopeRead =
  | { readonly ok: true; readonly data: unknown; readonly trace: AnsweredTrace }
  | {
      readonly ok: false;
      readonly kind: ConnectorErrorKind;
      readonly trace: CallTrace;
    };

const noEnvelope: EnvelopeReading = {
  kind: "noAnswer",
  trace: { kind: "noAnswer", why: "noEnvelope" },
};

function recordOf(diagnostics: unknown, code: CauseCode): AnsweredTrace {
  if (diagnostics === undefined)
    return { kind: "unrecorded", causeCode: code, why: "beforeHandler" };
  const status = fieldOf(diagnostics, "status");
  if (status !== "available")
    return { kind: "unrecorded", causeCode: code, why: "unavailable" };
  const file = fieldOf(diagnostics, "file");
  if (typeof file !== "string")
    return { kind: "unrecorded", causeCode: code, why: "noFile" };
  const key = diagnosticsKey(file);
  return key.ok
    ? { kind: "recorded", causeCode: code, diagnostics: key.value }
    : { kind: "unrecorded", causeCode: code, why: "noFile" };
}

export function readEnvelope(stdout: string): EnvelopeReading {
  let parsed: unknown;
  try {
    parsed = JSON.parse(stdout);
  } catch {
    return noEnvelope;
  }
  const result = fieldOf(parsed, "result");
  const code = fieldOf(result, "causeCode");
  const commandIdentity = fieldOf(result, "commandIdentity");
  const outcome = fieldOf(result, "outcome");
  if (
    typeof code !== "string" ||
    typeof commandIdentity !== "string" ||
    typeof outcome !== "string"
  )
    return noEnvelope;
  const branded = causeCode(code);
  if (!branded.ok) return noEnvelope;
  return {
    kind: "answered",
    answer: {
      causeCode: branded.value,
      commandIdentity,
      outcome,
      data: fieldOf(result, "data"),
      trace: recordOf(fieldOf(parsed, "diagnostics"), branded.value),
    },
  };
}

function failureKind(code: CauseCode): ConnectorErrorKind {
  return code.startsWith("DOMAIN_DEADLINE_") ? "deadline" : "feed";
}

function readOfEnvelope(stdout: string, command: string): EnvelopeRead {
  const reading = readEnvelope(stdout);
  if (reading.kind === "noAnswer")
    return { ok: false, kind: "feed", trace: reading.trace };
  const { answer } = reading;
  if (answer.outcome === "success" && answer.commandIdentity === command)
    return { ok: true, data: answer.data, trace: answer.trace };
  return {
    ok: false,
    kind: failureKind(answer.causeCode),
    trace: answer.trace,
  };
}

export function readOutcome(
  outcome: CliOutcome,
  command: string,
): EnvelopeRead {
  switch (outcome.kind) {
    case "exited":
      return readOfEnvelope(outcome.stdout, command);
    case "killed":
      return {
        ok: false,
        kind: "unreachable",
        trace: { kind: "noAnswer", why: "timeout" },
      };
    case "oversized":
      return {
        ok: false,
        kind: "feed",
        trace: { kind: "noAnswer", why: "noEnvelope" },
      };
    case "failedToStart":
      return {
        ok: false,
        kind: "unreachable",
        trace: { kind: "noAnswer", why: "noEnvelope" },
      };
    default:
      return outcome satisfies never;
  }
}
