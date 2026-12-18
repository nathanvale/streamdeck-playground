import { isAbsolute } from "node:path";
import { acEntityId } from "./ac-brands.ts";
import type { AcEntityId } from "./ac-brands.ts";
import { lightSettingPath } from "./light-setting.ts";

export type AcDialConfig = {
  readonly homeAssistantUrl: string;
  readonly tokenReference: string;
  readonly tokenWrapper: string;
  readonly roomName: string;
  readonly airConditioner: AcEntityId;
};

type AcConfigParseResult =
  | { readonly ok: true; readonly config: AcDialConfig }
  | {
      readonly ok: false;
      readonly kind: "config" | "token" | "missingEntity";
      readonly reason: string;
    };

export const acConfigPath = lightSettingPath;

function trimmedField(source: object, field: string): string | undefined {
  const raw: unknown = Reflect.get(source, field);
  const text = typeof raw === "string" ? raw.trim() : "";
  return text === "" ? undefined : text;
}

function validBaseUrl(value: string | undefined): string | undefined {
  if (value === undefined || value.includes("?") || value.includes("#"))
    return undefined;
  const parsed = URL.parse(value);
  if (parsed === null) return undefined;
  return parsed.protocol === "http:" || parsed.protocol === "https:"
    ? value.replace(/\/+$/, "")
    : undefined;
}

function validTokenReference(value: string | undefined): string | undefined {
  return value !== undefined && value.startsWith("op://") && value.length > 5
    ? value
    : undefined;
}

function validTokenWrapper(value: string | undefined): string | undefined {
  return value !== undefined && isAbsolute(value) ? value : undefined;
}

function parseAirConditionerField(source: object):
  | { readonly ok: true; readonly entity: AcEntityId }
  | {
      readonly ok: false;
      readonly kind: "missingEntity" | "config";
      readonly reason: string;
    } {
  const raw: unknown = Reflect.get(source, "airConditioner");
  if (raw === undefined) {
    return {
      ok: false,
      kind: "missingEntity",
      reason: "airConditioner is not set in light-dial.json.",
    };
  }
  if (typeof raw !== "string") {
    return {
      ok: false,
      kind: "config",
      reason: "airConditioner must be a climate entity id.",
    };
  }
  const branded = acEntityId(raw);
  if (!branded.ok) {
    return {
      ok: false,
      kind: "config",
      reason: "airConditioner must be a climate entity id.",
    };
  }
  return { ok: true, entity: branded.value };
}

export function parseAcDialConfig(text: string): AcConfigParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        ok: false,
        kind: "config",
        reason: "The AC dial setting file is not valid JSON.",
      };
    }
    throw error;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      kind: "config",
      reason: "The AC dial setting must be a JSON object.",
    };
  }
  const homeAssistantUrl = validBaseUrl(
    trimmedField(parsed, "homeAssistantUrl"),
  );
  if (homeAssistantUrl === undefined) {
    return {
      ok: false,
      kind: "config",
      reason: "homeAssistantUrl must be an http or https URL.",
    };
  }
  const tokenWrapper = validTokenWrapper(trimmedField(parsed, "tokenWrapper"));
  if (tokenWrapper === undefined) {
    return {
      ok: false,
      kind: "config",
      reason: "tokenWrapper must be an absolute path.",
    };
  }
  const roomName = trimmedField(parsed, "roomName");
  if (roomName === undefined) {
    return {
      ok: false,
      kind: "config",
      reason: "roomName must be a non-empty string.",
    };
  }
  const entity = parseAirConditionerField(parsed);
  if (!entity.ok) return entity;
  const tokenReference = validTokenReference(
    trimmedField(parsed, "tokenReference"),
  );
  if (tokenReference === undefined) {
    return {
      ok: false,
      kind: "token",
      reason: "tokenReference must be a valid op:// reference.",
    };
  }
  return {
    ok: true,
    config: Object.freeze({
      homeAssistantUrl,
      tokenReference,
      tokenWrapper,
      roomName,
      airConditioner: entity.entity,
    }),
  };
}
