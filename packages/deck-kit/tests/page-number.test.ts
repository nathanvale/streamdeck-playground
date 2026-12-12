import { expect, test } from "bun:test";
import { pageNumber } from "../contract/brands.ts";
import { seeded } from "./support/random.ts";

const refused = { ok: false, why: "invalid-page-number" } as const;

function accepted(value: number): number | undefined {
  const result = pageNumber(value);
  return result.ok ? result.value : undefined;
}

test("page number 1 is accepted and page number 0 is refused", () => {
  expect(accepted(1)).toBe(1);
  expect(pageNumber(0)).toEqual(refused);
});

test("every whole number from 1 up is a page number", () => {
  const random = seeded(20261212);
  for (let round = 0; round < 200; round += 1) {
    const value = 1 + random.below(10_000);
    expect(accepted(value)).toBe(value);
  }
  expect(accepted(Number.MAX_SAFE_INTEGER)).toBe(Number.MAX_SAFE_INTEGER);
});

test("every whole number below 1 is refused", () => {
  const random = seeded(1212);
  const values = [0, Number.MIN_SAFE_INTEGER];
  for (let round = 0; round < 200; round += 1)
    values.push(-1 - random.below(10_000));
  for (const value of values) expect(pageNumber(value)).toEqual(refused);
});

test("a fraction, NaN or infinity is refused", () => {
  for (const value of [1.5, 0.5, Number.NaN, Number.POSITIVE_INFINITY])
    expect(pageNumber(value)).toEqual(refused);
});

test("a whole number past the safe integers is refused", () => {
  for (const value of [Number.MAX_SAFE_INTEGER + 1, Number.MAX_VALUE])
    expect(pageNumber(value)).toEqual(refused);
});
