import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { minTargetTemperature } from "./ac-brands.ts";
import type { TargetTemperature } from "./ac-brands.ts";
import type { AcDialConfig } from "./ac-config.ts";
import type { AcFeedOutput } from "./ac-output.ts";

type AcClientResult =
  | { readonly ok: true; readonly output: AcFeedOutput }
  | {
      readonly ok: false;
      readonly kind: "unreachable" | "refused";
      readonly cause?: unknown;
    };

type TokenFetchResult =
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly cause?: unknown };

type FetchRequest = (url: string, init: RequestInit) => Promise<Response>;

const tokenTimeoutMilliseconds = 10_000;
const tokenOutputLimitBytes = 4_096;
const tokenShutdownMilliseconds = 1_000;
const homeAssistantTimeoutMilliseconds = 5_000;
const defaultTemperatureStep = 1;

export async function fetchAcHomeAssistantToken(
  programs: ProgramsCapability,
  config: AcDialConfig,
  parsePath: (value: string) => ParsedPath,
  signal: AbortSignal,
): Promise<TokenFetchResult> {
  if (signal.aborted) return { ok: false };
  try {
    const inspected = await programs.inspect({
      executable: parsePath(config.tokenWrapper),
      args: ["op", "read", config.tokenReference],
      timeoutMilliseconds: tokenTimeoutMilliseconds,
      outputLimitBytes: tokenOutputLimitBytes,
      shutdownMilliseconds: tokenShutdownMilliseconds,
    });
    const token =
      inspected.exitCode === 0 && !inspected.outputTruncated
        ? inspected.stdout.trim()
        : "";
    return token === "" ? { ok: false } : { ok: true, token };
  } catch (error) {
    return { ok: false, cause: error };
  }
}

function parseTemperatureStep(attributes: object): number | undefined {
  const rawStep: unknown = Reflect.get(attributes, "target_temp_step");
  if (rawStep === undefined || rawStep === null) return defaultTemperatureStep;
  if (typeof rawStep !== "number" || !Number.isFinite(rawStep) || rawStep <= 0)
    return undefined;
  return rawStep;
}

function parseHomeAssistantAcState(
  roomName: string,
  raw: unknown,
): AcFeedOutput | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const state: unknown = Reflect.get(raw, "state");
  if (state !== "off" && state !== "cool") return undefined;
  const attributes: unknown = Reflect.get(raw, "attributes");
  if (typeof attributes !== "object" || attributes === null) return undefined;
  const maxTemp: unknown = Reflect.get(attributes, "max_temp");
  if (
    typeof maxTemp !== "number" ||
    !Number.isFinite(maxTemp) ||
    maxTemp < minTargetTemperature
  ) {
    return undefined;
  }
  const temperatureStep = parseTemperatureStep(attributes);
  if (temperatureStep === undefined) return undefined;
  if (state === "off") {
    return {
      roomName,
      mode: "off",
      maxTemperature: maxTemp,
      temperatureStep,
    };
  }
  const rawTarget: unknown = Reflect.get(attributes, "temperature");
  if (typeof rawTarget !== "number" || !Number.isFinite(rawTarget)) {
    return undefined;
  }
  return {
    roomName,
    mode: "cool",
    targetTemperature: rawTarget,
    maxTemperature: maxTemp,
    temperatureStep,
  };
}

function requestSignal(signal: AbortSignal): AbortSignal {
  return AbortSignal.any([
    signal,
    AbortSignal.timeout(homeAssistantTimeoutMilliseconds),
  ]);
}

export async function readAirConditioner(
  config: AcDialConfig,
  token: string,
  signal: AbortSignal,
  fetchImpl: FetchRequest = fetch,
): Promise<AcClientResult> {
  if (signal.aborted) return { ok: false, kind: "unreachable" };
  const endpoint = `${config.homeAssistantUrl}/api/states/${encodeURIComponent(config.airConditioner.value)}`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "GET",
      headers: { Authorization: `Bearer ${token}` },
      signal: requestSignal(signal),
    });
  } catch (error) {
    return { ok: false, kind: "unreachable", cause: error };
  }
  if (!response.ok) return { ok: false, kind: "refused" };
  let body: unknown;
  try {
    body = await response.json();
  } catch (error) {
    return { ok: false, kind: "refused", cause: error };
  }
  const parsed = parseHomeAssistantAcState(config.roomName, body);
  if (parsed === undefined) return { ok: false, kind: "refused" };
  return { ok: true, output: parsed };
}

type ServicePostResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly kind: "unreachable" | "refused";
      readonly cause?: unknown;
    };

async function postAcService(
  config: AcDialConfig,
  token: string,
  service: "set_hvac_mode" | "set_temperature",
  payload: Readonly<Record<string, unknown>>,
  signal: AbortSignal,
  fetchImpl: FetchRequest,
): Promise<ServicePostResult> {
  if (signal.aborted) return { ok: false, kind: "unreachable" };
  const endpoint = `${config.homeAssistantUrl}/api/services/climate/${service}`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: requestSignal(signal),
    });
  } catch (error) {
    return { ok: false, kind: "unreachable", cause: error };
  }
  if (!response.ok) return { ok: false, kind: "refused" };
  return { ok: true };
}

export async function setAirConditionerState(
  config: AcDialConfig,
  token: string,
  mode: "cool" | "off",
  signal: AbortSignal,
  fetchImpl: FetchRequest = fetch,
): Promise<AcClientResult> {
  const posted = await postAcService(
    config,
    token,
    "set_hvac_mode",
    {
      entity_id: config.airConditioner.value,
      hvac_mode: mode,
    },
    signal,
    fetchImpl,
  );
  if (!posted.ok) return posted;
  if (signal.aborted) return { ok: false, kind: "unreachable" };
  return readAirConditioner(config, token, signal, fetchImpl);
}

export async function setAirConditionerTemperature(
  config: AcDialConfig,
  token: string,
  target: TargetTemperature,
  signal: AbortSignal,
  fetchImpl: FetchRequest = fetch,
): Promise<AcClientResult> {
  const posted = await postAcService(
    config,
    token,
    "set_temperature",
    {
      entity_id: config.airConditioner.value,
      temperature: target.value,
    },
    signal,
    fetchImpl,
  );
  if (!posted.ok) return posted;
  if (signal.aborted) return { ok: false, kind: "unreachable" };
  return readAirConditioner(config, token, signal, fetchImpl);
}
