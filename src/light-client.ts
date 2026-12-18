import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { decodeStrict } from "../scripts/strict-text.ts";
import {
  brightnessPercent,
  maxBrightnessPercent,
  minBrightnessPercent,
} from "./light-brands.ts";
import type { BrightnessPercent } from "./light-brands.ts";
import type { LightCliOutput } from "./light-output.ts";
import type { LightDialSetting } from "./light-setting.ts";

type HomeAssistantLightState =
  | { readonly power: "off" }
  | { readonly power: "on"; readonly brightness: BrightnessPercent };

type LightClientResult =
  | { readonly ok: true; readonly output: LightCliOutput }
  | {
      readonly ok: false;
      readonly kind: "unreachable" | "refused";
      readonly cause?: unknown;
    };

type TokenFetchResult =
  | { readonly ok: true; readonly token: string }
  | { readonly ok: false; readonly cause?: unknown };

export type FetchRequest = (
  url: string,
  init: RequestInit,
) => Promise<Response>;

type HomeAssistantJsonResult =
  | { readonly ok: true; readonly body: unknown }
  | { readonly ok: false; readonly kind: "refused"; readonly cause: unknown };

export async function readHomeAssistantJson(
  response: Response,
): Promise<HomeAssistantJsonResult> {
  try {
    const decoded = decodeStrict(new Uint8Array(await response.arrayBuffer()));
    if (decoded.kind === "not-utf8") {
      return { ok: false, kind: "refused", cause: decoded.cause };
    }
    return { ok: true, body: JSON.parse(decoded.text) };
  } catch (error) {
    return { ok: false, kind: "refused", cause: error };
  }
}

const tokenTimeoutMilliseconds = 10_000;
const tokenOutputLimitBytes = 4_096;
const tokenShutdownMilliseconds = 1_000;
const homeAssistantTimeoutMilliseconds = 5_000;

export async function fetchHomeAssistantToken(
  programs: ProgramsCapability,
  setting: LightDialSetting,
  parsePath: (value: string) => ParsedPath,
): Promise<TokenFetchResult> {
  try {
    const result = await programs.inspect({
      executable: parsePath(setting.tokenWrapper),
      args: ["op", "read", setting.tokenReference],
      timeoutMilliseconds: tokenTimeoutMilliseconds,
      outputLimitBytes: tokenOutputLimitBytes,
      shutdownMilliseconds: tokenShutdownMilliseconds,
    });
    if (result.exitCode !== 0 || result.outputTruncated) {
      return { ok: false };
    }
    const token = result.stdout.trim();
    if (token.length === 0) return { ok: false };
    return { ok: true, token };
  } catch (error) {
    return { ok: false, cause: error };
  }
}

function homeAssistantBrightnessToPercent(
  brightness: number,
): BrightnessPercent | undefined {
  if (!Number.isFinite(brightness) || brightness < 0 || brightness > 255) {
    return undefined;
  }
  const rounded = Math.round((brightness / 255) * 100);
  const clamped = Math.min(
    maxBrightnessPercent,
    Math.max(minBrightnessPercent, rounded),
  );
  const branded = brightnessPercent(clamped);
  return branded.ok ? branded.value : undefined;
}

function parseHomeAssistantLightState(
  raw: unknown,
): HomeAssistantLightState | undefined {
  if (typeof raw !== "object" || raw === null) return undefined;
  const state: unknown = Reflect.get(raw, "state");
  if (state === "off") return { power: "off" };
  if (state !== "on") return undefined;
  const attributes: unknown = Reflect.get(raw, "attributes");
  if (typeof attributes !== "object" || attributes === null) return undefined;
  const rawBrightness: unknown = Reflect.get(attributes, "brightness");
  if (typeof rawBrightness !== "number") return undefined;
  const pct = homeAssistantBrightnessToPercent(rawBrightness);
  if (pct === undefined) return undefined;
  return { power: "on", brightness: pct };
}

function combineRoomLights(
  roomName: string,
  states: readonly HomeAssistantLightState[],
): LightCliOutput {
  const onLevels: number[] = [];
  for (const entry of states) {
    switch (entry.power) {
      case "off":
        break;
      case "on":
        onLevels.push(entry.brightness.value);
        break;
      default: {
        const unexpected: never = entry satisfies never;
        throw new Error(`unexpected-power:${String(unexpected)}`);
      }
    }
  }
  if (onLevels.length === 0) {
    return { roomName, power: "off" };
  }
  let sum = 0;
  for (const level of onLevels) sum += level;
  const mean = Math.min(
    maxBrightnessPercent,
    Math.max(minBrightnessPercent, Math.round(sum / onLevels.length)),
  );
  return { roomName, power: "on", brightnessPercent: mean };
}

export async function readRoomLights(
  setting: LightDialSetting,
  token: string,
  fetchImpl: FetchRequest = fetch,
): Promise<LightClientResult> {
  const states: HomeAssistantLightState[] = [];
  for (const entity of setting.roomLights) {
    const endpoint = `${setting.homeAssistantUrl}/api/states/${encodeURIComponent(entity.value)}`;
    let response: Response;
    try {
      response = await fetchImpl(endpoint, {
        method: "GET",
        headers: { Authorization: `Bearer ${token}` },
        signal: AbortSignal.timeout(homeAssistantTimeoutMilliseconds),
      });
    } catch (error) {
      return { ok: false, kind: "unreachable", cause: error };
    }
    if (!response.ok) {
      return { ok: false, kind: "refused" };
    }
    const json = await readHomeAssistantJson(response);
    if (!json.ok) return json;
    const parsed = parseHomeAssistantLightState(json.body);
    if (parsed === undefined) {
      return { ok: false, kind: "refused" };
    }
    states.push(parsed);
  }
  return { ok: true, output: combineRoomLights(setting.roomName, states) };
}

type ServicePostResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      readonly kind: "unreachable" | "refused";
      readonly cause?: unknown;
    };

async function postLightService(
  setting: LightDialSetting,
  token: string,
  service: "turn_on" | "turn_off",
  payload: Readonly<Record<string, unknown>>,
  fetchImpl: FetchRequest,
): Promise<ServicePostResult> {
  const endpoint = `${setting.homeAssistantUrl}/api/services/light/${service}`;
  let response: Response;
  try {
    response = await fetchImpl(endpoint, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(homeAssistantTimeoutMilliseconds),
    });
  } catch (error) {
    return { ok: false, kind: "unreachable", cause: error };
  }
  if (!response.ok) {
    return { ok: false, kind: "refused" };
  }
  return { ok: true };
}

export async function setRoomLightsBrightness(
  setting: LightDialSetting,
  token: string,
  target: BrightnessPercent,
  fetchImpl: FetchRequest = fetch,
): Promise<LightClientResult> {
  const posted = await postLightService(
    setting,
    token,
    "turn_on",
    {
      entity_id: setting.roomLights.map((light) => light.value),
      brightness_pct: target.value,
    },
    fetchImpl,
  );
  if (!posted.ok) return posted;
  return {
    ok: true,
    output: {
      roomName: setting.roomName,
      power: "on",
      brightnessPercent: target.value,
    },
  };
}

export async function turnRoomLightsOff(
  setting: LightDialSetting,
  token: string,
  fetchImpl: FetchRequest = fetch,
): Promise<LightClientResult> {
  const posted = await postLightService(
    setting,
    token,
    "turn_off",
    { entity_id: setting.roomLights.map((light) => light.value) },
    fetchImpl,
  );
  if (!posted.ok) return posted;
  return {
    ok: true,
    output: { roomName: setting.roomName, power: "off" },
  };
}

export async function turnRoomLightsOn(
  setting: LightDialSetting,
  token: string,
  fetchImpl: FetchRequest = fetch,
): Promise<LightClientResult> {
  const posted = await postLightService(
    setting,
    token,
    "turn_on",
    { entity_id: setting.roomLights.map((light) => light.value) },
    fetchImpl,
  );
  if (!posted.ok) return posted;
  return readRoomLights(setting, token, fetchImpl);
}
