import {
  actionId,
  clicks,
  milliseconds,
} from "../../plugin/brands.ts";
import type { ActionId, Clicks, Milliseconds } from "../../plugin/brands.ts";
import { brightnessPercent } from "../../src/light-brands.ts";
import type { BrightnessPercent } from "../../src/light-brands.ts";

export function mustActionId(value: string): ActionId {
  const result = actionId(value);
  if (!result.ok) throw new Error(`invalid actionId: ${value}`);
  return result.value;
}

export function mustClicks(value: number): Clicks {
  const result = clicks(value);
  if (!result.ok) throw new Error(`invalid clicks: ${String(value)}`);
  return result.value;
}

export function mustPercent(value: number): BrightnessPercent {
  const result = brightnessPercent(value);
  if (!result.ok) throw new Error(`invalid brightness: ${String(value)}`);
  return result.value;
}

export function mustMilliseconds(value: number): Milliseconds {
  const result = milliseconds(value);
  if (!result.ok) throw new Error(`invalid milliseconds: ${String(value)}`);
  return result.value;
}
