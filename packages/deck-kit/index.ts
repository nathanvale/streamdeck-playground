import * as brands from "./contract/brands.ts";
import type * as pieces from "./contract/pieces.ts";
import type * as recipes from "./contract/recipes.ts";
import { deckCore as coreDeckCore } from "./core/deck-core.ts";
import { parseDeckLogLine as coreParseDeckLogLine } from "./core/deck-log-line.ts";
import { fieldOf as coreFieldOf } from "./core/field.ts";
import { plug as corePlug } from "./core/plug.ts";
import { sdkAdapter as streamDeckSdkAdapter } from "./stream-deck/sdk-adapter.ts";

export type {
  ActionId,
  BrandResult,
  Bytes,
  CauseCode,
  Clicks,
  CommitSha,
  ConnectorId,
  ControlId,
  DeviceId,
  DiagnosticsKey,
  LayoutKey,
  LayoutPath,
  LogFile,
  LogFolder,
  LogTime,
  Milliseconds,
  PageIndex,
  PanelPath,
  ProfileName,
  StripCoordinate,
  StripPoint,
  SvgMarkup,
} from "./contract/brands.ts";
export type * from "./contract/connector.ts";
export type * from "./contract/deck-core.ts";
export type * from "./contract/recipes.ts";
export type * from "./contract/surface.ts";
export type { LightWatchLine } from "./contract/live-feed.ts";
export type { SdkAdapter } from "./stream-deck/sdk-adapter.ts";

export type NoteLink = brands.NoteLink;
export type NamedView = pieces.NamedView;
export type Intent<Shared, View> = recipes.Intent<Shared, View>;
export type KeyCard = recipes.KeyCard;
export type KeyRecipe<Shared, View> = recipes.KeyRecipe<Shared, View>;
export type SharedReading<Shared> = recipes.SharedReading<Shared>;
export type ViewSlot<View> = recipes.ViewSlot<View>;

export const causeCode = brands.causeCode;
export const connectorId = brands.connectorId;
export const controlId = brands.controlId;
export const diagnosticsKey = brands.diagnosticsKey;
export const logTime = brands.logTime;
export const milliseconds = brands.milliseconds;
export const noteLink = brands.noteLink;
export const svgMarkup = brands.svgMarkup;
export const valueOrThrow = brands.valueOrThrow;
export const fieldOf = coreFieldOf;
export const deckCore = coreDeckCore;
export const parseDeckLogLine = coreParseDeckLogLine;
export const plug = corePlug;
export const sdkAdapter = streamDeckSdkAdapter;
