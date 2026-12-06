import type { NoteLink } from "../contract/brands.ts";
import type { Gesture, Intent } from "../contract/recipes.ts";

export function ignore(): Intent<never, never> {
  return { kind: "none" };
}

export function openLink<Shared, View>(
  linkOf: (state: Shared, view: View) => NoteLink | undefined,
): Gesture<Shared, View> {
  return (state, view) => {
    const link = linkOf(state, view);
    return link === undefined ? { kind: "none" } : { kind: "open", link };
  };
}
