import type {
  ActionId,
  BrandResult,
  Clicks,
  ConnectorId,
  ControlId,
  DeviceId,
  LogTime,
  Milliseconds,
  NoteLink,
  StripPoint,
} from "./brands.ts";
import type {
  Connector,
  ConnectorFailureKind,
  CallTrace,
} from "./connector.ts";
import type { Recipe } from "./recipes.ts";
import type { Surface } from "./surface.ts";

declare const plugBrand: unique symbol;
export type Plug = { readonly [plugBrand]: true; readonly id: ControlId };

export declare function plug<Shared, View>(
  id: ControlId,
  connector: Connector<Shared>,
  recipe: Recipe<Shared, View>,
): Plug;

export type DeckCopy = {
  readonly id: ActionId;
  readonly device: DeviceId;
  readonly control: ControlId;
  readonly saved: unknown;
};

export type DeckInput =
  | { readonly kind: "keyDown" }
  | { readonly kind: "keyUp" }
  | {
      readonly kind: "turn";
      readonly clicks: Clicks;
      readonly dial: "pushedIn" | "released";
    }
  | { readonly kind: "dialPress" }
  | { readonly kind: "stripTap"; readonly at: StripPoint }
  | { readonly kind: "longTouch"; readonly at: StripPoint };

export type DeckEvent =
  | { readonly kind: "systemWoke" }
  | { readonly kind: "deviceConnected"; readonly device: DeviceId }
  | { readonly kind: "deviceDisconnected"; readonly device: DeviceId };

export type AppearResult =
  | { readonly kind: "placed" }
  | { readonly kind: "unknownControl"; readonly control: ControlId };

export type DeckLog =
  | {
      readonly kind: "readLanded";
      readonly connector: ConnectorId;
      readonly took: Milliseconds;
    }
  | {
      readonly kind: "readFailed";
      readonly connector: ConnectorId;
      readonly took: Milliseconds;
      readonly failureKind: ConnectorFailureKind;
      readonly trace: CallTrace;
    }
  | {
      readonly kind: "sendLanded";
      readonly connector: ConnectorId;
      readonly control: ControlId;
      readonly took: Milliseconds;
    }
  | {
      readonly kind: "sendRefused";
      readonly connector: ConnectorId;
      readonly control: ControlId;
      readonly took: Milliseconds;
      readonly failureKind: ConnectorFailureKind;
      readonly trace: CallTrace;
    }
  | {
      readonly kind: "sendUnknown";
      readonly connector: ConnectorId;
      readonly control: ControlId;
      readonly took: Milliseconds;
      readonly trace: CallTrace;
    }
  | { readonly kind: "wentStale"; readonly connector: ConnectorId }
  | { readonly kind: "wentFresh"; readonly connector: ConnectorId }
  | {
      readonly kind: "surfaceFailed";
      readonly control: ControlId;
      readonly failed: "display" | "save" | "open" | "jump";
    }
  | { readonly kind: "unknownControl"; readonly control: ControlId }
  | { readonly kind: "eventIgnored"; readonly event: DeckEvent["kind"] }
  | {
      readonly kind: "caught";
      readonly where: "schedule" | "appear" | "input";
    };

export type OpenOutcome =
  | { readonly kind: "opened" }
  | { readonly kind: "failed" };

export type DeckCorePorts = {
  readonly surface: Surface;
  readonly open: (link: NoteLink) => Promise<OpenOutcome>;
  readonly now: () => Milliseconds;
  readonly schedule: (
    callback: () => Promise<void>,
    delay: Milliseconds,
  ) => () => void;
  readonly log: (event: DeckLog) => void;
};

export type DeckTiming = {
  readonly holdAfter: Milliseconds;
  readonly staleAfterFailures: number;
};

export type DeckCore = {
  readonly appear: (copy: DeckCopy) => Promise<AppearResult>;
  readonly disappear: (copy: ActionId) => void;
  readonly input: (copy: ActionId, input: DeckInput) => Promise<void>;
  readonly event: (event: DeckEvent) => void;
  readonly stop: () => void;
};

export declare function deckCore(
  ports: DeckCorePorts,
  timing: DeckTiming,
  plugs: ReadonlyArray<Plug>,
): DeckCore;

// Interface: One line of the plugin log as the SDK adapter writes it for each DeckLog entry: a wire format, spelled out alone.
// Interface: The SDK adapter logs each DeckLog entry through the SDK logger's "deck" scope
// Interface: as one message: the marker `deck-log/1`, a space, then this object as JSON. The SDK file
// Interface: target prefixes the line with its own time, level and scope, so a reader
// Interface: finds the `deck-log/1 ` marker and parses the JSON after it. `at` is the
// Interface: injected `now()` written with `toISOString()`.
export type DeckLogLine = {
  readonly at: LogTime;
  readonly entry: DeckLog;
};

export declare function parseDeckLogLine(
  line: string,
): BrandResult<DeckLogLine, "not-deck-log" | "invalid-deck-log">;
