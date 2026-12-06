import type { LayoutKey, LayoutPath } from "../contract/brands.ts";
import type { StripCard } from "../contract/recipes.ts";

export function textStripCard(
  layout: LayoutPath,
  values: ReadonlyArray<readonly [LayoutKey, string | number]>,
): StripCard {
  return { layout, values: new Map(values) };
}
