import type {
  ActionId,
  DeviceId,
  LayoutPath,
  PageNumber,
  ProfileName,
} from "./brands.ts";
import type {
  DialHints,
  KeyCard,
  SavedView,
  Signal,
  StripCard,
} from "./recipes.ts";

export type SurfaceResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly kind: "display" };

export type Surface = {
  readonly drawKey: (copy: ActionId, card: KeyCard) => Promise<SurfaceResult>;
  readonly setStripLayout: (
    copy: ActionId,
    layout: LayoutPath,
  ) => Promise<SurfaceResult>;
  readonly drawStrip: (
    copy: ActionId,
    card: StripCard,
  ) => Promise<SurfaceResult>;
  readonly setHints: (
    copy: ActionId,
    hints: DialHints,
  ) => Promise<SurfaceResult>;
  readonly signal: (copy: ActionId, signal: Signal) => Promise<SurfaceResult>;
  readonly saveView: (
    copy: ActionId,
    saved: SavedView,
  ) => Promise<SurfaceResult>;
  readonly jump: (
    device: DeviceId,
    profile: ProfileName,
    page: PageNumber,
  ) => Promise<SurfaceResult>;
};
