export type Random = {
  readonly next: () => number;
  readonly below: (limit: number) => number;
  readonly pick: <Item>(items: ReadonlyArray<Item>) => Item;
};

export function seeded(seed: number): Random {
  let state = seed >>> 0;
  const next = (): number => {
    state = (state + 0x6d2b79f5) >>> 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4294967296;
  };
  const below = (limit: number): number => Math.floor(next() * limit);
  return {
    next,
    below,
    pick: (items) => {
      const chosen = items[below(items.length)];
      if (chosen === undefined)
        throw new Error("Nothing to pick from an empty list.");
      return chosen;
    },
  };
}
