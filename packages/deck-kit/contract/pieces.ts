import type { LayoutKey, LayoutPath, NoteLink, SvgMarkup } from "./brands.ts";
import type {
  Gesture,
  Intent,
  KeyCard,
  Look,
  NoView,
  StripCard,
  ViewSlot,
} from "./recipes.ts";

export type StaleCards<Shared, View, Card> = {
  readonly fresh: (state: Shared, view: View) => Card;
  readonly unread: Card;
  readonly offline: Card;
  readonly markStale: (card: Card) => Card;
};

export function withStale<Shared, View, Card>(
  cards: StaleCards<Shared, View, Card>,
): Look<Shared, View, Card> {
  const { fresh, unread, offline, markStale } = cards;
  return (reading, view) => {
    switch (reading.kind) {
      case "unread":
        return unread;
      case "failing":
        return offline;
      case "read": {
        const card = fresh(reading.state, view);
        return reading.freshness === "stale" ? markStale(card) : card;
      }
      default:
        return reading satisfies never;
    }
  };
}

export const ignore = (): Intent<never, never> => ({ kind: "none" });

export declare function toggle<Shared, View>(
  isOn: (state: Shared) => boolean,
  off: Gesture<Shared, View>,
  on: Gesture<Shared, View>,
): Gesture<Shared, View>;

export declare function openLink<Shared, View>(
  linkOf: (state: Shared, view: View) => NoteLink | undefined,
): Gesture<Shared, View>;

export declare function textKeyCard(lines: {
  readonly title: string;
  readonly detail: string;
  readonly mark: "none" | "offline";
}): KeyCard;

export declare function svgKeyImage(markup: string): SvgMarkup;

export declare function textStripCard(
  layout: LayoutPath,
  values: ReadonlyArray<readonly [LayoutKey, string | number]>,
): StripCard;

export declare const noView: ViewSlot<NoView>;

export type NamedView =
  | { readonly kind: "first" }
  | { readonly kind: "named"; readonly name: string };

export declare function rememberByName(settingKey: string): ViewSlot<NamedView>;
