import { brightnessPercent } from "./light-brands.ts";
import type { BrightnessPercent } from "./light-brands.ts";
import {
  setRoomLightsBrightness,
  turnRoomLightsOff,
  turnRoomLightsOn,
} from "./light-client.ts";
import type { LightDialSetting } from "./light-setting.ts";

export type LightSetRequest =
  | { readonly kind: "brightness"; readonly brightness: BrightnessPercent }
  | { readonly kind: "power"; readonly power: "on" | "off" };

export const lightSetEffects = ["light.state"] as const;

type LightSetEffect = (typeof lightSetEffects)[number];

export function parseLightSetRequest(
  rawBrightness: number | undefined,
  rawPower: string | undefined,
): LightSetRequest | undefined {
  if (rawBrightness !== undefined && rawPower !== undefined) return undefined;
  if (rawBrightness !== undefined) {
    const target = brightnessPercent(rawBrightness);
    return target.ok
      ? { kind: "brightness", brightness: target.value }
      : undefined;
  }
  if (rawPower === "on" || rawPower === "off") {
    return { kind: "power", power: rawPower };
  }
  return undefined;
}

export function lightSetEffect(request: LightSetRequest): LightSetEffect {
  switch (request.kind) {
    case "brightness":
    case "power":
      return "light.state";
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function lightSetFacts(
  roomName: string,
  request: LightSetRequest,
):
  | { readonly roomName: string; readonly brightnessPercent: number }
  | { readonly roomName: string; readonly power: "on" | "off" } {
  switch (request.kind) {
    case "brightness":
      return { roomName, brightnessPercent: request.brightness.value };
    case "power":
      return { roomName, power: request.power };
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function runLightSetRequest(
  setting: LightDialSetting,
  token: string,
  request: LightSetRequest,
) {
  switch (request.kind) {
    case "brightness":
      return setRoomLightsBrightness(setting, token, request.brightness);
    case "power":
      return request.power === "off"
        ? turnRoomLightsOff(setting, token)
        : turnRoomLightsOn(setting, token);
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function lightSetCompletedMessage(request: LightSetRequest): string {
  switch (request.kind) {
    case "brightness":
      return `Set brightness to ${String(request.brightness.value)}%.`;
    case "power":
      return request.power === "off"
        ? "Switched the Room lights off."
        : "Switched the Room lights on.";
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function lightSetUnconfirmedMessage(
  request: LightSetRequest,
  how: string,
): string {
  switch (request.kind) {
    case "brightness":
      return `Sent brightness ${String(request.brightness.value)}% to the Room lights; Home Assistant ${how}, so the outcome is unknown.`;
    case "power":
      return `Sent ${request.power} to the Room lights; Home Assistant ${how}, so the outcome is unknown.`;
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}
