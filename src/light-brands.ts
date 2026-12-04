const brightnessPercentBrand: unique symbol = Symbol("BrightnessPercent");
const lightEntityIdBrand: unique symbol = Symbol("LightEntityId");

export type BrightnessPercent = {
  readonly [brightnessPercentBrand]: true;
  readonly value: number;
};

export type LightEntityId = {
  readonly [lightEntityIdBrand]: true;
  readonly value: string;
};

export type BrandResult<Value, Reason extends string> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly reason: Reason };

export const minBrightnessPercent = 1;
export const maxBrightnessPercent = 100;

export function brightnessPercent(
  value: number,
): BrandResult<BrightnessPercent, "brightness-out-of-range"> {
  if (
    !Number.isSafeInteger(value) ||
    value < minBrightnessPercent ||
    value > maxBrightnessPercent
  ) {
    return { ok: false, reason: "brightness-out-of-range" };
  }
  return {
    ok: true,
    value: Object.freeze({ [brightnessPercentBrand]: true as const, value }),
  };
}

const lightEntityPattern = /^light\.[a-z0-9_]+$/;

export function lightEntityId(
  value: string,
): BrandResult<LightEntityId, "invalid-light-entity-id"> {
  if (!lightEntityPattern.test(value)) {
    return { ok: false, reason: "invalid-light-entity-id" };
  }
  return {
    ok: true,
    value: Object.freeze({ [lightEntityIdBrand]: true as const, value }),
  };
}
