import { commonCauses } from "agent-cli-kernel";
import { decodeStrict } from "../scripts/strict-text.ts";
import type { StrictDecodeResult } from "../scripts/strict-text.ts";

const leadingByteOrderMark = "\uFEFF";

export function readJsonText(bytes: Uint8Array): StrictDecodeResult {
  const decoded = decodeStrict(bytes);
  if (decoded.kind !== "ok") return decoded;
  if (decoded.text.startsWith(leadingByteOrderMark)) {
    return { kind: "ok", text: decoded.text.slice(1) };
  }
  return decoded;
}

export const noInput = {
  arguments: [],
  options: [],
  constraints: [],
  deadlineSupported: false,
  additionalArguments: false,
  additionalOptions: false,
} as const;

export const noEffects = {
  completed: [],
  remaining: [],
  uncertain: [],
  inventoryComplete: true,
} as const;

export const succeeded =
  "SUCCESS_UNCHANGED" satisfies keyof typeof commonCauses;

export const refusedRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "next",
} as const;

export const handoffRow = {
  outcome: "refused",
  transactionState: "unchanged",
  failureClass: "domain",
  exitCode: 3,
  retryable: false,
  guidance: "handoff",
} as const;

export const stationWords = {
  retryDelayPolicy: { kind: "none" },
  reachability: "required",
  unreachableRationale: null,
} as const;
