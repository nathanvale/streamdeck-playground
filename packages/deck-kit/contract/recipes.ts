import type {
  Clicks,
  LayoutKey,
  LayoutPath,
  NoteLink,
  PageNumber,
  PanelPath,
  ProfileName,
  StripPoint,
  SvgMarkup,
} from "./brands.ts";

export type CardFreshness = "fresh" | "stale";

// Interface: unread: no read has finished yet. failing: no read has ever succeeded, and
// Interface: the last two failed in a row; drawn as an Offline card with no values.
// Interface: read: the last good values, fresh or stale after two failed reads.
export type SharedReading<Shared> =
  | { readonly kind: "unread" }
  | { readonly kind: "failing" }
  | {
      readonly kind: "read";
      readonly state: Shared;
      readonly freshness: CardFreshness;
    };

export type Signal = "tick" | "warning";

export type Intent<Shared, View> =
  | { readonly kind: "none" }
  | { readonly kind: "send"; readonly target: Shared }
  | { readonly kind: "view"; readonly next: View }
  | { readonly kind: "open"; readonly link: NoteLink }
  | { readonly kind: "signal"; readonly signal: Signal }
  | {
      readonly kind: "jump";
      readonly profile: ProfileName;
      readonly page: PageNumber;
    };

export type Gesture<Shared, View> = (
  shared: Shared,
  view: View,
) => Intent<Shared, View>;

export type Turn<Shared, View> = (
  shared: Shared,
  view: View,
  clicks: Clicks,
) => Intent<Shared, View>;

export type Tap<Shared, View> = (
  shared: Shared,
  view: View,
  at: StripPoint,
) => Intent<Shared, View>;

export type KeyCard = { readonly image: SvgMarkup };

export type StripCard = {
  readonly layout: LayoutPath;
  readonly values: ReadonlyMap<LayoutKey, string | number>;
};

export type Look<Shared, View, Card> = (
  reading: SharedReading<Shared>,
  view: View,
) => Card;

export type SavedView = Readonly<Record<string, string | number | boolean>>;

export type ViewSlot<View> = {
  readonly parse: (saved: unknown) => View;
  readonly save: (view: View) => SavedView;
  readonly panel:
    | { readonly kind: "none" }
    | { readonly kind: "panel"; readonly path: PanelPath };
};

export type DialHints = {
  readonly turn: string;
  readonly press: string;
  readonly touch: string;
  readonly longTouch: string;
};

export type KeyRecipe<Shared, View> = {
  readonly kind: "key";
  readonly view: ViewSlot<View>;
  readonly press: Gesture<Shared, View>;
  readonly hold: Gesture<Shared, View>;
  readonly card: Look<Shared, View, KeyCard>;
};

export type DialRecipe<Shared, View> = {
  readonly kind: "dial";
  readonly view: ViewSlot<View>;
  readonly turn: Turn<Shared, View>;
  readonly pressedTurn: Turn<Shared, View>;
  readonly press: Gesture<Shared, View>;
  readonly tap: Tap<Shared, View>;
  readonly longTouch: Tap<Shared, View>;
  readonly card: Look<Shared, View, StripCard>;
  readonly hints: DialHints;
};

export type Recipe<Shared, View> =
  | KeyRecipe<Shared, View>
  | DialRecipe<Shared, View>;

export type NoView = { readonly kind: "none" };
