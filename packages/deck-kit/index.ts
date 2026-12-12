import * as brands from "./contract/brands.ts";
import type * as piecesContract from "./contract/pieces.ts";
import type * as recipes from "./contract/recipes.ts";
import { deckCore as coreDeckCore } from "./core/deck-core.ts";
import { parseDeckLogLine as coreParseDeckLogLine } from "./core/deck-log-line.ts";
import { fieldOf as coreFieldOf } from "./core/field.ts";
import { plug as corePlug, plugKind as corePlugKind } from "./core/plug.ts";
import {
  ignore as pieceIgnore,
  noView as pieceNoView,
  openLink as pieceOpenLink,
  rememberByName as pieceRememberByName,
  svgKeyImage as pieceSvgKeyImage,
  textKeyCard as pieceTextKeyCard,
  textStripCard as pieceTextStripCard,
  toggle as pieceToggle,
  withStale as pieceWithStale,
} from "./pieces/pieces.ts";
import { sdkAdapter as streamDeckSdkAdapter } from "./stream-deck/sdk-adapter.ts";

export type {
  ActionId,
  BrandResult,
  Bytes,
  CauseCode,
  CommitSha,
  ConnectorId,
  ControlId,
  DeviceId,
  DiagnosticsKey,
  LogFile,
  LogFolder,
  LogTime,
  Milliseconds,
  PageNumber,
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

export type Clicks = brands.Clicks;
export type LayoutKey = brands.LayoutKey;
export type LayoutPath = brands.LayoutPath;
export type NoteLink = brands.NoteLink;
export type NamedView = piecesContract.NamedView;
export type DialRecipe<Shared, View> = recipes.DialRecipe<Shared, View>;
export type Intent<Shared, View> = recipes.Intent<Shared, View>;
export type KeyCard = recipes.KeyCard;
export type KeyRecipe<Shared, View> = recipes.KeyRecipe<Shared, View>;
export type NoView = recipes.NoView;
export type SharedReading<Shared> = recipes.SharedReading<Shared>;
export type StripCard = recipes.StripCard;
export type ViewSlot<View> = recipes.ViewSlot<View>;

export const actionId = brands.actionId;
export const causeCode = brands.causeCode;
export const clicks = brands.clicks;
export const connectorId = brands.connectorId;
export const controlId = brands.controlId;
export const deviceId = brands.deviceId;
export const diagnosticsKey = brands.diagnosticsKey;
export const layoutKey = brands.layoutKey;
export const layoutPath = brands.layoutPath;
export const logTime = brands.logTime;
export const milliseconds = brands.milliseconds;
export const noteLink = brands.noteLink;
export const stripCoordinate = brands.stripCoordinate;
export const svgMarkup = brands.svgMarkup;
export const valueOrThrow = brands.valueOrThrow;
export const fieldOf = coreFieldOf;
export const deckCore = coreDeckCore;
export const parseDeckLogLine = coreParseDeckLogLine;
export const plug = corePlug;
export const plugKind = corePlugKind;
export const sdkAdapter = streamDeckSdkAdapter;
export const ignore = pieceIgnore;
export const noView = pieceNoView;
export const openLink = pieceOpenLink;
export const rememberByName = pieceRememberByName;
export const svgKeyImage = pieceSvgKeyImage;
export const textKeyCard = pieceTextKeyCard;
export const textStripCard = pieceTextStripCard;
export const toggle = pieceToggle;
export const withStale = pieceWithStale;
