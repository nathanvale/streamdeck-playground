import type { Plug } from "./deck-core.ts";

declare const actionIdBrand: unique symbol;
declare const deviceIdBrand: unique symbol;
declare const controlIdBrand: unique symbol;
declare const connectorIdBrand: unique symbol;
declare const clicksBrand: unique symbol;
declare const millisecondsBrand: unique symbol;
declare const noteLinkBrand: unique symbol;
declare const stripCoordinateBrand: unique symbol;
declare const svgMarkupBrand: unique symbol;
declare const layoutPathBrand: unique symbol;
declare const layoutKeyBrand: unique symbol;
declare const panelPathBrand: unique symbol;
declare const profileNameBrand: unique symbol;
declare const pageNumberBrand: unique symbol;
declare const causeCodeBrand: unique symbol;
declare const diagnosticsKeyBrand: unique symbol;
declare const logTimeBrand: unique symbol;
declare const logFolderBrand: unique symbol;
declare const logFileBrand: unique symbol;
declare const bytesBrand: unique symbol;
declare const commitShaBrand: unique symbol;

export type ActionId = string & { readonly [actionIdBrand]: true };
export type DeviceId = string & { readonly [deviceIdBrand]: true };
export type ControlId = string & { readonly [controlIdBrand]: true };
export type ConnectorId = string & { readonly [connectorIdBrand]: true };
export type Clicks = number & { readonly [clicksBrand]: true };
export type Milliseconds = number & { readonly [millisecondsBrand]: true };
export type NoteLink = string & { readonly [noteLinkBrand]: true };
export type StripCoordinate = number & {
  readonly [stripCoordinateBrand]: true;
};
export type SvgMarkup = string & { readonly [svgMarkupBrand]: true };
export type LayoutPath = string & { readonly [layoutPathBrand]: true };
export type LayoutKey = string & { readonly [layoutKeyBrand]: true };
export type PanelPath = string & { readonly [panelPathBrand]: true };
export type ProfileName = string & { readonly [profileNameBrand]: true };
// Interface: Pages count from 1; the SDK's 0-based page is converted by the ticket that wires jumps.
export type PageNumber = number & { readonly [pageNumberBrand]: true };
export type CauseCode = string & { readonly [causeCodeBrand]: true };
export type DiagnosticsKey = string & { readonly [diagnosticsKeyBrand]: true };
export type LogTime = string & { readonly [logTimeBrand]: true };
export type LogFolder = string & { readonly [logFolderBrand]: true };
export type LogFile = string & { readonly [logFileBrand]: true };
export type Bytes = number & { readonly [bytesBrand]: true };
export type CommitSha = string & { readonly [commitShaBrand]: true };

export type BrandResult<Value, Why extends string> =
  | { readonly ok: true; readonly value: Value }
  | { readonly ok: false; readonly why: Why };

export type StripPoint = {
  readonly x: StripCoordinate;
  readonly y: StripCoordinate;
};

export function valueOrThrow<Value, Why extends string>(
  result: BrandResult<Value, Why>,
): Value {
  if (!result.ok)
    throw new Error(`A value failed its brand check: ${result.why}.`);
  return result.value;
}

export function plugOf(id: ControlId): Plug {
  return { id } as Plug;
}

const causeCodePattern = /^[A-Z][A-Z0-9]*(?:_[A-Z0-9]+)*$/;
const runIdPattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;
const isoTimePattern = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/;
const idLimit = 256;
const logExtension = ".jsonl";

function idText(value: string): boolean {
  return value.length > 0 && value.length <= idLimit && value.trim() === value;
}

export function actionId(
  value: string,
): BrandResult<ActionId, "invalid-action-id"> {
  return idText(value)
    ? { ok: true, value: value as ActionId }
    : { ok: false, why: "invalid-action-id" };
}

export function deviceId(
  value: string,
): BrandResult<DeviceId, "invalid-device-id"> {
  return idText(value)
    ? { ok: true, value: value as DeviceId }
    : { ok: false, why: "invalid-device-id" };
}

export function profileName(
  value: string,
): BrandResult<ProfileName, "invalid-profile-name"> {
  return idText(value)
    ? { ok: true, value: value as ProfileName }
    : { ok: false, why: "invalid-profile-name" };
}

export function pageNumber(
  value: number,
): BrandResult<PageNumber, "invalid-page-number"> {
  return Number.isSafeInteger(value) && value >= 1
    ? { ok: true, value: value as PageNumber }
    : { ok: false, why: "invalid-page-number" };
}

export function controlId(
  value: string,
): BrandResult<ControlId, "invalid-control-id"> {
  return idText(value)
    ? { ok: true, value: value as ControlId }
    : { ok: false, why: "invalid-control-id" };
}

export function connectorId(
  value: string,
): BrandResult<ConnectorId, "invalid-connector-id"> {
  return idText(value)
    ? { ok: true, value: value as ConnectorId }
    : { ok: false, why: "invalid-connector-id" };
}

export function milliseconds(
  value: number,
): BrandResult<Milliseconds, "invalid-milliseconds"> {
  return Number.isFinite(value) && value >= 0
    ? { ok: true, value: value as Milliseconds }
    : { ok: false, why: "invalid-milliseconds" };
}

export function clicks(value: number): BrandResult<Clicks, "invalid-clicks"> {
  return Number.isSafeInteger(value)
    ? { ok: true, value: value as Clicks }
    : { ok: false, why: "invalid-clicks" };
}

export function stripCoordinate(
  value: number,
): BrandResult<StripCoordinate, "invalid-strip-coordinate"> {
  return Number.isFinite(value) && value >= 0
    ? { ok: true, value: value as StripCoordinate }
    : { ok: false, why: "invalid-strip-coordinate" };
}

export function layoutPath(
  value: string,
): BrandResult<LayoutPath, "invalid-layout-path"> {
  return idText(value)
    ? { ok: true, value: value as LayoutPath }
    : { ok: false, why: "invalid-layout-path" };
}

export function layoutKey(
  value: string,
): BrandResult<LayoutKey, "invalid-layout-key"> {
  return idText(value)
    ? { ok: true, value: value as LayoutKey }
    : { ok: false, why: "invalid-layout-key" };
}

// Interface: Accepts only an obsidian: address, the one scheme a Note link may open.
export function noteLink(
  value: string,
): BrandResult<NoteLink, "invalid-note-link"> {
  try {
    return new URL(value).protocol === "obsidian:"
      ? { ok: true, value: value as NoteLink }
      : { ok: false, why: "invalid-note-link" };
  } catch {
    return { ok: false, why: "invalid-note-link" };
  }
}

export function svgMarkup(
  value: string,
): BrandResult<SvgMarkup, "invalid-svg-markup"> {
  return value.startsWith("<svg") && value.endsWith("</svg>")
    ? { ok: true, value: value as SvgMarkup }
    : { ok: false, why: "invalid-svg-markup" };
}

export function causeCode(
  value: string,
): BrandResult<CauseCode, "invalid-cause-code"> {
  return value.length <= idLimit && causeCodePattern.test(value)
    ? { ok: true, value: value as CauseCode }
    : { ok: false, why: "invalid-cause-code" };
}

// Interface: Parses a diagnostics file path: the key is its basename less `.jsonl`, the run id.
export function diagnosticsKey(
  value: string,
): BrandResult<DiagnosticsKey, "invalid-diagnostics-key"> {
  const base = value.slice(value.lastIndexOf("/") + 1);
  const runId = base.endsWith(logExtension)
    ? base.slice(0, base.length - logExtension.length)
    : "";
  return runIdPattern.test(runId)
    ? { ok: true, value: runId as DiagnosticsKey }
    : { ok: false, why: "invalid-diagnostics-key" };
}

// Interface: An ISO 8601 UTC time with milliseconds, as `new Date(ms).toISOString()` writes it.
export function logTime(
  value: string,
): BrandResult<LogTime, "invalid-log-time"> {
  return isoTimePattern.test(value) &&
    !Number.isNaN(Date.parse(value)) &&
    new Date(value).toISOString() === value
    ? { ok: true, value: value as LogTime }
    : { ok: false, why: "invalid-log-time" };
}
