import { connectorId, fieldOf, milliseconds, valueOrThrow } from "deck-kit";
import type { Connector, ConnectorResult, SendOutcome } from "deck-kit";
import {
  minTargetTemperature,
  targetTemperature,
} from "../../src/ac-brands.ts";
import type { AcState } from "../recipes/ac-dial.ts";
import type { CliRun } from "./cli-run.ts";
import { readOutcome, sendOutcome } from "./kernel-envelope.ts";

const readCommand = "streamdeck-playground.ac-read";
const setCommand = "streamdeck-playground.ac-set";
const deadlineMilliseconds = "4000";
const refreshMilliseconds = 60000;

function parseAcState(raw: unknown): AcState | undefined {
  const roomName = fieldOf(raw, "roomName");
  const mode = fieldOf(raw, "mode");
  const maxTemperature = fieldOf(raw, "maxTemperature");
  const temperatureStep = fieldOf(raw, "temperatureStep");
  if (typeof roomName !== "string" || roomName.trim() === "") return undefined;
  if (
    typeof maxTemperature !== "number" ||
    !Number.isFinite(maxTemperature) ||
    maxTemperature < minTargetTemperature
  ) {
    return undefined;
  }
  if (
    typeof temperatureStep !== "number" ||
    !Number.isFinite(temperatureStep) ||
    temperatureStep <= 0
  ) {
    return undefined;
  }
  if (mode === "off") {
    return { roomName, mode: "off", maxTemperature, temperatureStep };
  }
  if (mode === "cool") {
    const rawTarget = fieldOf(raw, "targetTemperature");
    if (typeof rawTarget !== "number") return undefined;
    const branded = targetTemperature(rawTarget);
    if (!branded.ok || branded.value.value > maxTemperature) return undefined;
    return {
      roomName,
      mode: "cool",
      targetTemperature: branded.value.value,
      maxTemperature,
      temperatureStep,
    };
  }
  return undefined;
}

function setArgs(target: AcState): ReadonlyArray<string> {
  switch (target.mode) {
    case "off":
      return [
        "ac",
        "set",
        "--mode",
        "off",
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ];
    case "starting":
      return [
        "ac",
        "set",
        "--mode",
        "cool",
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ];
    case "cool":
      return [
        "ac",
        "set",
        "--temperature",
        String(target.targetTemperature),
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ];
    default:
      return target satisfies never;
  }
}

export type AcStateLog =
  | { readonly mode: "off" }
  | { readonly mode: "cool"; readonly targetTemperature: number };

function logAcState(
  log: ((entry: AcStateLog) => void) | undefined,
  state: AcState,
): void {
  if (log === undefined) return;
  switch (state.mode) {
    case "off":
      log({ mode: "off" });
      return;
    case "starting":
      return;
    case "cool":
      log({ mode: "cool", targetTemperature: state.targetTemperature });
      return;
    default:
      state satisfies never;
  }
}

export function acConnector(
  run: CliRun,
  log?: (entry: AcStateLog) => void,
): Connector<AcState> {
  async function fetch(): Promise<ConnectorResult<AcState>> {
    const read = readOutcome(
      await run([
        "ac",
        "read",
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ]),
      readCommand,
    );
    if (!read.ok) return read;
    const state = parseAcState(read.data);
    if (state === undefined)
      return { ok: false, kind: "refused", trace: read.trace };
    logAcState(log, state);
    return { ok: true, data: state };
  }

  async function send(target: AcState): Promise<SendOutcome<AcState>> {
    const sent = sendOutcome(await run(setArgs(target)), setCommand);
    if (sent.kind !== "landed") return sent;
    const state = parseAcState(sent.data);
    if (state === undefined) return { kind: "unknown", trace: sent.trace };
    logAcState(log, state);
    return { kind: "landed", state };
  }

  return {
    id: valueOrThrow(connectorId("ac")),
    read: {
      kind: "poll",
      fetch,
      every: valueOrThrow(milliseconds(refreshMilliseconds)),
    },
    write: { kind: "sends", send },
    linger: valueOrThrow(milliseconds(0)),
  };
}
