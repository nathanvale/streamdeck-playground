import type { Milliseconds } from "../contract/brands.ts";

export type KeyRelease = "press" | "hold";

export class KeyEngine {
  readonly #holdAfter: Milliseconds;
  #downAt: Milliseconds | undefined;

  constructor(holdAfter: Milliseconds) {
    this.#holdAfter = holdAfter;
  }

  down(at: Milliseconds): void {
    this.#downAt = at;
  }

  up(at: Milliseconds): KeyRelease | undefined {
    const downAt = this.#downAt;
    this.#downAt = undefined;
    if (downAt === undefined) return undefined;
    return at - downAt >= this.#holdAfter ? "hold" : "press";
  }
}
