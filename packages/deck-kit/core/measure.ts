import { milliseconds, valueOrThrow } from "../contract/brands.ts";
import type { Milliseconds } from "../contract/brands.ts";

export function elapsed(from: Milliseconds, to: Milliseconds): Milliseconds {
  return valueOrThrow(milliseconds(Math.max(0, to - from)));
}
