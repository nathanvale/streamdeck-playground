import { milliseconds, valueOrThrow } from "../contract/brands.ts";
import type { Milliseconds } from "../contract/brands.ts";

type Timer = {
  readonly id: number;
  readonly due: number;
  readonly callback: () => Promise<void>;
};

export type FakeClock = {
  readonly now: () => Milliseconds;
  readonly schedule: (
    callback: () => Promise<void>,
    delay: Milliseconds,
  ) => () => void;
  readonly advance: (by: number) => Promise<void>;
  readonly pending: () => number;
};

export function fakeClock(start = 0): FakeClock {
  let current = start;
  let nextId = 0;
  const timers = new Map<number, Timer>();

  function earliest(limit: number): Timer | undefined {
    return [...timers.values()]
      .filter((timer) => timer.due <= limit)
      .sort((a, b) => a.due - b.due || a.id - b.id)[0];
  }

  return {
    now: () => valueOrThrow(milliseconds(current)),
    schedule: (callback, delay) => {
      nextId += 1;
      const id = nextId;
      timers.set(id, { id, due: current + delay, callback });
      return () => {
        timers.delete(id);
      };
    },
    advance: async (by) => {
      const limit = current + by;
      for (let due = earliest(limit); due; due = earliest(limit)) {
        timers.delete(due.id);
        current = Math.max(current, due.due);
        await due.callback();
      }
      current = limit;
    },
    pending: () => timers.size,
  };
}
