import type { BrandResult } from "../src/light-brands.ts";

declare const actionIdBrand: unique symbol;
declare const clicksBrand: unique symbol;
declare const millisecondsBrand: unique symbol;
declare const brightnessStepBrand: unique symbol;

export type ActionId = string & { readonly [actionIdBrand]: true };
export type Clicks = number & { readonly [clicksBrand]: true };
export type Milliseconds = number & { readonly [millisecondsBrand]: true };
export type BrightnessStep = number & { readonly [brightnessStepBrand]: true };

export function actionId(
  value: string,
): BrandResult<ActionId, "empty-action-id"> {
  if (value.trim() === "") {
    return { ok: false, reason: "empty-action-id" };
  }
  return { ok: true, value: value as ActionId };
}

export function clicks(value: number): BrandResult<Clicks, "invalid-clicks"> {
  if (!Number.isSafeInteger(value)) {
    return { ok: false, reason: "invalid-clicks" };
  }
  return { ok: true, value: value as Clicks };
}

export function milliseconds(
  value: number,
): BrandResult<Milliseconds, "invalid-milliseconds"> {
  if (!Number.isSafeInteger(value) || value < 0) {
    return { ok: false, reason: "invalid-milliseconds" };
  }
  return { ok: true, value: value as Milliseconds };
}

export function brightnessStep(
  value: number,
): BrandResult<BrightnessStep, "invalid-brightness-step"> {
  if (!Number.isSafeInteger(value) || value < 1 || value > 100) {
    return { ok: false, reason: "invalid-brightness-step" };
  }
  return { ok: true, value: value as BrightnessStep };
}
