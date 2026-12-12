import { causeCode, diagnosticsKey, fieldOf } from "deck-kit";
import type { CallTrace, CauseCode, ConnectorFailureKind } from "deck-kit";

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
  readonly transactionState: string | undefined;
  readonly data: unknown;
  readonly trace: AnsweredTrace;
};

type EnvelopeReading =
  | { readonly kind: "answered"; readonly answer: EnvelopeAnswer }
  | { readonly kind: "noAnswer"; readonly trace: NoAnswerTrace };

type EnvelopeRead =
  | { readonly ok: true; readonly data: unknown; readonly trace: AnsweredTrace }
  | {
      readonly ok: false;
      readonly kind: ConnectorFailureKind;
      readonly trace: CallTrace;
    };

type EnvelopeSend =
  | {
      readonly kind: "landed";
      readonly data: unknown;
      readonly trace: AnsweredTrace;
    }
  | {
      readonly kind: "refused";
      readonly failureKind: ConnectorFailureKind;
      readonly trace: CallTrace;
    }
  | { readonly kind: "unknown"; readonly trace: CallTrace };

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
  const transactionState = fieldOf(result, "transactionState");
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
      transactionState:
        typeof transactionState === "string" ? transactionState : undefined,
      data: fieldOf(result, "data"),
      trace: recordOf(fieldOf(parsed, "diagnostics"), branded.value),
    },
  };
}

const causeFailureKinds: ReadonlyMap<string, ConnectorFailureKind> = new Map([
  ["DOMAIN_LIGHT_SETTING_MISSING", "setting"],
  ["DOMAIN_LIGHT_SETTING_INVALID", "setting"],
  ["DOMAIN_AC_SETTING_MISSING", "setting"],
  ["DOMAIN_AC_SETTING_INVALID", "setting"],
  ["DOMAIN_AC_ENTITY_MISSING", "setting"],
  ["DOMAIN_LIGHT_TOKEN_UNAVAILABLE", "token"],
  ["DOMAIN_AC_TOKEN_UNAVAILABLE", "token"],
  ["DOMAIN_LIGHT_UNREACHABLE", "unreachable"],
  ["DOMAIN_LIGHT_SET_UNCONFIRMED", "unreachable"],
  ["DOMAIN_LIGHT_SET_HELD", "unreachable"],
  ["DOMAIN_LIGHT_SET_UNRESOLVED", "unreachable"],
  ["DOMAIN_LIGHT_SET_UNAVAILABLE", "unreachable"],
  ["DOMAIN_LIGHT_PROGRAM_STOP", "unreachable"],
  ["DOMAIN_AC_UNREACHABLE", "unreachable"],
  ["DOMAIN_AC_SET_UNCONFIRMED", "unreachable"],
  ["DOMAIN_AC_SET_HELD", "unreachable"],
  ["DOMAIN_AC_SET_UNRESOLVED", "unreachable"],
  ["DOMAIN_AC_SET_UNAVAILABLE", "unreachable"],
  ["DOMAIN_AC_PROGRAM_STOP", "unreachable"],
  ["DOMAIN_LIGHT_REFUSED", "refused"],
  ["DOMAIN_AC_REFUSED", "refused"],
]);

function failureKindOf(
  code: CauseCode,
  fallback: ConnectorFailureKind,
): ConnectorFailureKind {
  if (code.startsWith("DOMAIN_DEADLINE_")) return "deadline";
  return causeFailureKinds.get(code) ?? fallback;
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
    kind: failureKindOf(answer.causeCode, "feed"),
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

function sendOfEnvelope(stdout: string, command: string): EnvelopeSend {
  const reading = readEnvelope(stdout);
  if (reading.kind === "noAnswer")
    return { kind: "unknown", trace: reading.trace };
  const { answer } = reading;
  if (answer.outcome === "success" && answer.commandIdentity === command)
    return { kind: "landed", data: answer.data, trace: answer.trace };
  if (answer.transactionState === "unchanged")
    return {
      kind: "refused",
      failureKind: failureKindOf(answer.causeCode, "refused"),
      trace: answer.trace,
    };
  return { kind: "unknown", trace: answer.trace };
}

export function sendOutcome(
  outcome: CliOutcome,
  command: string,
): EnvelopeSend {
  switch (outcome.kind) {
    case "exited":
      return sendOfEnvelope(outcome.stdout, command);
    case "killed":
      return {
        kind: "unknown",
        trace: { kind: "noAnswer", why: "timeout" },
      };
    case "oversized":
      return {
        kind: "unknown",
        trace: { kind: "noAnswer", why: "noEnvelope" },
      };
    case "failedToStart":
      return {
        kind: "refused",
        failureKind: "unreachable",
        trace: { kind: "noAnswer", why: "noEnvelope" },
      };
    default:
      return outcome satisfies never;
  }
}
