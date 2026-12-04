import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import { brightnessPercent } from "../src/light-brands.ts";
import type { LightCliOutput } from "../src/light-output.ts";
import type { ConnectorErrorKind, ConnectorResult } from "./dial-engine.ts";
import type { LightState } from "./light-connector.ts";

const execute = promisify(execFile);

type Execute = (
  command: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

const cliTimeoutMilliseconds = 15_000;
const cliMaxBufferBytes = 262_144;

function mapCauseCode(causeCode: unknown): ConnectorErrorKind {
  switch (causeCode) {
    case "DOMAIN_LIGHT_SETTING_MISSING":
    case "DOMAIN_LIGHT_SETTING_INVALID":
      return "setting";
    case "DOMAIN_LIGHT_TOKEN_UNAVAILABLE":
      return "token";
    case "DOMAIN_LIGHT_UNREACHABLE":
    case "DOMAIN_LIGHT_SET_UNCONFIRMED":
    case "DOMAIN_LIGHT_SET_HELD":
    case "DOMAIN_LIGHT_SET_UNRESOLVED":
    case "DOMAIN_LIGHT_SET_UNAVAILABLE":
      return "unreachable";
    case "DOMAIN_LIGHT_REFUSED":
    default:
      return "refused";
  }
}

function parseWireOutput(raw: unknown): LightCliOutput | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const roomName: unknown = Reflect.get(raw, "roomName");
  const power: unknown = Reflect.get(raw, "power");
  if (typeof roomName !== "string" || roomName.trim() === "") return undefined;
  if (power === "off") return { roomName, power: "off" };
  if (power === "on") {
    const level: unknown = Reflect.get(raw, "brightnessPercent");
    if (typeof level !== "number") return undefined;
    return { roomName, power: "on", brightnessPercent: level };
  }
  return undefined;
}

function parseCliEnvelope(
  stdout: string,
  expectedIdentity:
    | "streamdeck-playground.light-read"
    | "streamdeck-playground.light-set",
): ConnectorResult<LightState> {
  let envelope: unknown;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    return { ok: false, kind: "refused" };
  }
  if (typeof envelope !== "object" || envelope === null) {
    return { ok: false, kind: "refused" };
  }
  const result: unknown = Reflect.get(envelope, "result");
  if (typeof result !== "object" || result === null) {
    return { ok: false, kind: "refused" };
  }
  if (Reflect.get(result, "commandIdentity") !== expectedIdentity) {
    return { ok: false, kind: "refused" };
  }
  const causeCode: unknown = Reflect.get(result, "causeCode");
  const successCause =
    expectedIdentity === "streamdeck-playground.light-set"
      ? "SUCCESS_COMPLETED"
      : "SUCCESS_UNCHANGED";
  if (causeCode !== successCause) {
    return { ok: false, kind: mapCauseCode(causeCode) };
  }
  const wire = parseWireOutput(Reflect.get(result, "data"));
  if (wire === undefined) return { ok: false, kind: "refused" };
  switch (wire.power) {
    case "off":
      return { ok: true, data: { roomName: wire.roomName, power: "off" } };
    case "on": {
      const branded = brightnessPercent(wire.brightnessPercent);
      if (!branded.ok) return { ok: false, kind: "refused" };
      return {
        ok: true,
        data: {
          roomName: wire.roomName,
          power: "on",
          brightness: branded.value,
        },
      };
    }
    default: {
      const unexpected: never = wire satisfies never;
      throw new Error(`unexpected-wire:${String(unexpected)}`);
    }
  }
}

function extractStdoutFromError(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const stdout: unknown = Reflect.get(error, "stdout");
  return typeof stdout === "string" && stdout.trim().length > 0
    ? stdout
    : undefined;
}

export function lightCliRunner(
  bunPath: string,
  cliPath: string,
  run: Execute = execute,
): {
  readonly read: () => Promise<ConnectorResult<LightState>>;
  readonly set: (target: LightState) => Promise<ConnectorResult<LightState>>;
} {
  if (!isAbsolute(bunPath) || !isAbsolute(cliPath)) {
    throw new Error("light-cli-path");
  }

  async function invoke(
    args: string[],
    identity:
      | "streamdeck-playground.light-read"
      | "streamdeck-playground.light-set",
  ): Promise<ConnectorResult<LightState>> {
    try {
      const { stdout } = await run(bunPath, ["run", cliPath, ...args], {
        timeout: cliTimeoutMilliseconds,
        maxBuffer: cliMaxBufferBytes,
      });
      return parseCliEnvelope(stdout, identity);
    } catch (error: unknown) {
      const stdout = extractStdoutFromError(error);
      if (stdout !== undefined) {
        return parseCliEnvelope(stdout, identity);
      }
      return { ok: false, kind: "refused" };
    }
  }

  return {
    read: () =>
      invoke(["light", "read", "--json"], "streamdeck-playground.light-read"),
    set: (target) => {
      switch (target.power) {
        case "off":
          return invoke(
            ["light", "set", "--power", "off", "--json"],
            "streamdeck-playground.light-set",
          );
        case "restoring":
          return invoke(
            ["light", "set", "--power", "on", "--json"],
            "streamdeck-playground.light-set",
          );
        case "on":
          return invoke(
            [
              "light",
              "set",
              "--brightness",
              String(target.brightness.value),
              "--json",
            ],
            "streamdeck-playground.light-set",
          );
        default: {
          const unexpected: never = target satisfies never;
          throw new Error(`unexpected-power:${String(unexpected)}`);
        }
      }
    },
  };
}
