import { connectorId, fieldOf, milliseconds, valueOrThrow } from "deck-kit";
import type { Connector, ConnectorResult, SendOutcome } from "deck-kit";
import { brightnessPercent } from "../../src/light-brands.ts";
import type { LightState } from "../recipes/light-dial.ts";
import type { CliRun } from "./cli-run.ts";
import { readOutcome, sendOutcome } from "./kernel-envelope.ts";

const readCommand = "streamdeck-playground.light-read";
const setCommand = "streamdeck-playground.light-set";
const deadlineMilliseconds = "4000";
const refreshMilliseconds = 60000;

function parseLightState(raw: unknown): LightState | undefined {
  const roomName = fieldOf(raw, "roomName");
  const power = fieldOf(raw, "power");
  if (typeof roomName !== "string" || roomName.trim() === "") return undefined;
  if (power === "off") return { roomName, power: "off" };
  if (power === "on") {
    const level = fieldOf(raw, "brightnessPercent");
    if (typeof level !== "number") return undefined;
    const branded = brightnessPercent(level);
    return branded.ok
      ? { roomName, power: "on", brightness: branded.value.value }
      : undefined;
  }
  return undefined;
}

function setArgs(target: LightState): ReadonlyArray<string> {
  switch (target.power) {
    case "off":
      return [
        "light",
        "set",
        "--power",
        "off",
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ];
    case "restoring":
      return [
        "light",
        "set",
        "--power",
        "on",
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ];
    case "on":
      return [
        "light",
        "set",
        "--brightness",
        String(target.brightness),
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ];
    default:
      return target satisfies never;
  }
}

export type LightStateLog =
  | { readonly power: "off" }
  | { readonly power: "on"; readonly brightness: number };

function logLightState(
  log: ((entry: LightStateLog) => void) | undefined,
  state: LightState,
): void {
  if (log === undefined) return;
  switch (state.power) {
    case "off":
      log({ power: "off" });
      return;
    case "restoring":
      return;
    case "on":
      log({ power: "on", brightness: state.brightness });
      return;
    default:
      state satisfies never;
  }
}

export function lightConnector(
  run: CliRun,
  log?: (entry: LightStateLog) => void,
): Connector<LightState> {
  async function fetch(): Promise<ConnectorResult<LightState>> {
    const read = readOutcome(
      await run([
        "light",
        "read",
        "--json",
        "--deadline-ms",
        deadlineMilliseconds,
      ]),
      readCommand,
    );
    if (!read.ok) return read;
    const state = parseLightState(read.data);
    if (state === undefined)
      return { ok: false, kind: "refused", trace: read.trace };
    logLightState(log, state);
    return { ok: true, data: state };
  }

  async function send(target: LightState): Promise<SendOutcome<LightState>> {
    const sent = sendOutcome(await run(setArgs(target)), setCommand);
    if (sent.kind !== "landed") return sent;
    const state = parseLightState(sent.data);
    if (state === undefined) return { kind: "unknown", trace: sent.trace };
    logLightState(log, state);
    return { kind: "landed", state };
  }

  return {
    id: valueOrThrow(connectorId("lights")),
    read: {
      kind: "poll",
      fetch,
      every: valueOrThrow(milliseconds(refreshMilliseconds)),
    },
    write: { kind: "sends", send },
    linger: valueOrThrow(milliseconds(0)),
  };
}
