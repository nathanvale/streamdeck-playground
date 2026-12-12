import {
  causeCode,
  connectorId,
  controlId,
  diagnosticsKey,
  logTime,
  milliseconds,
} from "../contract/brands.ts";
import { fieldOf } from "./field.ts";
import type {
  BrandResult,
  ConnectorId,
  ControlId,
  Milliseconds,
} from "../contract/brands.ts";
import type { CallTrace, ConnectorFailureKind } from "../contract/connector.ts";
import type {
  DeckEvent,
  DeckLog,
  DeckLogLine,
  parseDeckLogLine as parseDeckLogLineSignature,
} from "../contract/deck-core.ts";

const marker = "deck-log/1 ";
const failureKinds: ReadonlyArray<ConnectorFailureKind> = [
  "feed",
  "setting",
  "token",
  "unreachable",
  "deadline",
  "refused",
];
const failedPlaces = ["display", "save", "open", "jump"] as const;
const eventKinds: ReadonlyArray<DeckEvent["kind"]> = [
  "systemWoke",
  "deviceConnected",
  "deviceDisconnected",
];
const callers = ["schedule", "appear", "input"] as const;
const noAnswerReasons = ["timeout", "noEnvelope", "rejected"] as const;
const unrecordedReasons = ["beforeHandler", "noFile", "unavailable"] as const;

function oneOf<Choice extends string>(
  value: unknown,
  choices: ReadonlyArray<Choice>,
): Choice | undefined {
  return choices.find((choice) => choice === value);
}

function textOf<Value>(
  value: unknown,
  brand: (text: string) => BrandResult<Value, string>,
): Value | undefined {
  if (typeof value !== "string") return undefined;
  const branded = brand(value);
  return branded.ok ? branded.value : undefined;
}

function connectorOf(entry: unknown): ConnectorId | undefined {
  return textOf(fieldOf(entry, "connector"), connectorId);
}

function controlOf(entry: unknown): ControlId | undefined {
  return textOf(fieldOf(entry, "control"), controlId);
}

function tookOf(entry: unknown): Milliseconds | undefined {
  const took = fieldOf(entry, "took");
  if (typeof took !== "number") return undefined;
  const branded = milliseconds(took);
  return branded.ok ? branded.value : undefined;
}

function keyOf(value: unknown): ReturnType<typeof diagnosticsKey> {
  return typeof value === "string" && !value.includes("/")
    ? diagnosticsKey(`${value}.jsonl`)
    : { ok: false, why: "invalid-diagnostics-key" };
}

function traceOf(entry: unknown): CallTrace | undefined {
  const trace = fieldOf(entry, "trace");
  const kind = fieldOf(trace, "kind");
  if (kind === "noAnswer") {
    const why = oneOf(fieldOf(trace, "why"), noAnswerReasons);
    return why === undefined ? undefined : { kind, why };
  }
  const code = textOf(fieldOf(trace, "causeCode"), causeCode);
  if (code === undefined) return undefined;
  if (kind === "unrecorded") {
    const why = oneOf(fieldOf(trace, "why"), unrecordedReasons);
    return why === undefined ? undefined : { kind, causeCode: code, why };
  }
  const key = keyOf(fieldOf(trace, "diagnostics"));
  return kind === "recorded" && key.ok
    ? { kind, causeCode: code, diagnostics: key.value }
    : undefined;
}

function failureKindOrOldErrorKind(
  entry: unknown,
): ConnectorFailureKind | undefined {
  const field =
    typeof entry === "object" &&
    entry !== null &&
    Object.hasOwn(entry, "failureKind")
      ? "failureKind"
      : "errorKind";
  return oneOf(fieldOf(entry, field), failureKinds);
}

type Reader = (entry: unknown) => DeckLog | undefined;

const readers: Readonly<Record<DeckLog["kind"], Reader>> = {
  readLanded: (entry) => {
    const connector = connectorOf(entry);
    const took = tookOf(entry);
    return connector && took !== undefined
      ? { kind: "readLanded", connector, took }
      : undefined;
  },
  readFailed: (entry) => {
    const connector = connectorOf(entry);
    const took = tookOf(entry);
    const failureKind = failureKindOrOldErrorKind(entry);
    const trace = traceOf(entry);
    return connector && took !== undefined && failureKind && trace
      ? { kind: "readFailed", connector, took, failureKind, trace }
      : undefined;
  },
  sendLanded: (entry) => {
    const connector = connectorOf(entry);
    const control = controlOf(entry);
    const took = tookOf(entry);
    return connector && control && took !== undefined
      ? { kind: "sendLanded", connector, control, took }
      : undefined;
  },
  sendRefused: (entry) => {
    const connector = connectorOf(entry);
    const control = controlOf(entry);
    const took = tookOf(entry);
    const failureKind = failureKindOrOldErrorKind(entry);
    const trace = traceOf(entry);
    return connector && control && took !== undefined && failureKind && trace
      ? { kind: "sendRefused", connector, control, took, failureKind, trace }
      : undefined;
  },
  sendUnknown: (entry) => {
    const connector = connectorOf(entry);
    const control = controlOf(entry);
    const took = tookOf(entry);
    const trace = traceOf(entry);
    return connector && control && took !== undefined && trace
      ? { kind: "sendUnknown", connector, control, took, trace }
      : undefined;
  },
  wentStale: (entry) => {
    const connector = connectorOf(entry);
    return connector ? { kind: "wentStale", connector } : undefined;
  },
  wentFresh: (entry) => {
    const connector = connectorOf(entry);
    return connector ? { kind: "wentFresh", connector } : undefined;
  },
  surfaceFailed: (entry) => {
    const control = controlOf(entry);
    const failed = oneOf(fieldOf(entry, "failed"), failedPlaces);
    return control && failed
      ? { kind: "surfaceFailed", control, failed }
      : undefined;
  },
  unknownControl: (entry) => {
    const control = controlOf(entry);
    return control ? { kind: "unknownControl", control } : undefined;
  },
  eventIgnored: (entry) => {
    const event = oneOf(fieldOf(entry, "event"), eventKinds);
    return event ? { kind: "eventIgnored", event } : undefined;
  },
  caught: (entry) => {
    const where = oneOf(fieldOf(entry, "where"), callers);
    return where ? { kind: "caught", where } : undefined;
  },
};

function entryOf(value: unknown): DeckLog | undefined {
  const kind = fieldOf(value, "kind");
  return Object.entries(readers).find(([name]) => name === kind)?.[1](value);
}

export const parseDeckLogLine: typeof parseDeckLogLineSignature = (line) => {
  const start = line.indexOf(marker);
  if (start < 0) return { ok: false, why: "not-deck-log" };
  let json: unknown;
  try {
    json = JSON.parse(line.slice(start + marker.length));
  } catch {
    return { ok: false, why: "invalid-deck-log" };
  }
  const at = textOf(fieldOf(json, "at"), logTime);
  const entry = entryOf(fieldOf(json, "entry"));
  return at !== undefined && entry !== undefined
    ? { ok: true, value: { at, entry } }
    : { ok: false, why: "invalid-deck-log" };
};

export function formatDeckLogLine(line: DeckLogLine): string {
  return `${marker}${JSON.stringify(line)}`;
}
