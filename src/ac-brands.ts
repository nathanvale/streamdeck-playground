const acEntityIdBrand: unique symbol = Symbol("AcEntityId");
const targetTemperatureBrand: unique symbol = Symbol("TargetTemperature");

export type AcEntityId = {
  readonly [acEntityIdBrand]: true;
  readonly value: string;
};

export type TargetTemperature = {
  readonly [targetTemperatureBrand]: true;
  readonly value: number;
};

type BrandResult<Value, Reason extends string> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly reason: Reason };

export const minTargetTemperature = 16;

const acEntityPattern = /^climate\.[a-z0-9_]+$/;

export function acEntityId(
  value: string,
): BrandResult<AcEntityId, "invalid-ac-entity-id"> {
  if (!acEntityPattern.test(value)) {
    return { ok: false, reason: "invalid-ac-entity-id" };
  }
  return {
    ok: true,
    value: Object.freeze({ [acEntityIdBrand]: true as const, value }),
  };
}

export function targetTemperature(
  value: number,
): BrandResult<TargetTemperature, "temperature-out-of-range"> {
  if (!Number.isFinite(value) || value < minTargetTemperature) {
    return { ok: false, reason: "temperature-out-of-range" };
  }
  return {
    ok: true,
    value: Object.freeze({ [targetTemperatureBrand]: true as const, value }),
  };
}
