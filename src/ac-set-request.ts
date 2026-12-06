import { targetTemperature } from "./ac-brands.ts";
import type { TargetTemperature } from "./ac-brands.ts";
import {
  setAirConditionerState,
  setAirConditionerTemperature,
} from "./ac-client.ts";
import type { AcDialConfig } from "./ac-config.ts";

export type AcSetRequest =
  | { readonly kind: "mode"; readonly mode: "cool" | "off" }
  | { readonly kind: "temperature"; readonly temperature: TargetTemperature };

export const acSetSteps = ["ac.state"] as const;

type AcSetStep = (typeof acSetSteps)[number];

export function parseAcSetRequest(
  rawMode: string | undefined,
  rawTemperature: string | undefined,
): AcSetRequest | undefined {
  if (rawMode !== undefined && rawTemperature !== undefined) return undefined;
  if (rawMode === "cool" || rawMode === "off") {
    return { kind: "mode", mode: rawMode };
  }
  if (rawTemperature !== undefined) {
    const parsed = Number(rawTemperature);
    const target = targetTemperature(parsed);
    return target.ok
      ? { kind: "temperature", temperature: target.value }
      : undefined;
  }
  return undefined;
}

export function acSetStep(request: AcSetRequest): AcSetStep {
  switch (request.kind) {
    case "mode":
    case "temperature":
      return "ac.state";
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function acSetFacts(
  roomName: string,
  request: AcSetRequest,
):
  | { readonly roomName: string; readonly mode: "cool" | "off" }
  | { readonly roomName: string; readonly targetTemperature: number } {
  switch (request.kind) {
    case "mode":
      return { roomName, mode: request.mode };
    case "temperature":
      return { roomName, targetTemperature: request.temperature.value };
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function runAcSetRequest(
  config: AcDialConfig,
  token: string,
  request: AcSetRequest,
  signal: AbortSignal,
) {
  switch (request.kind) {
    case "mode":
      return setAirConditionerState(config, token, request.mode, signal);
    case "temperature":
      return setAirConditionerTemperature(
        config,
        token,
        request.temperature,
        signal,
      );
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function acSetCompletedMessage(request: AcSetRequest): string {
  switch (request.kind) {
    case "mode":
      return request.mode === "off"
        ? "Switched the Air conditioner off."
        : "Switched the Air conditioner to cool.";
    case "temperature":
      return `Set target temperature to ${String(request.temperature.value)}C.`;
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

export function acSetUnconfirmedMessage(
  request: AcSetRequest,
  how: string,
): string {
  switch (request.kind) {
    case "mode":
      return `Sent ${request.mode} to the Air conditioner; Home Assistant ${how}, so the outcome is unknown.`;
    case "temperature":
      return `Sent target temperature ${String(request.temperature.value)}C to the Air conditioner; Home Assistant ${how}, so the outcome is unknown.`;
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}
