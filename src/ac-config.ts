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

function nonEmptyString(source: object, field: string): string | undefined {
  const raw: unknown = Reflect.get(source, field);
  if (typeof raw !== "string") return undefined;
  const trimmed = raw.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}

function parseHomeAssistantUrl(source: object): string | undefined {
  const raw = nonEmptyString(source, "homeAssistantUrl");
  if (raw === undefined) return undefined;
  if (raw.includes("?") || raw.includes("#")) return undefined;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return undefined;
    }
    return raw.replace(/\/+$/, "");
  } catch {
    return undefined;
  }
}

function parseTokenReference(source: object): string | undefined {
  const raw = nonEmptyString(source, "tokenReference");
  if (raw === undefined) return undefined;
  if (!raw.startsWith("op://") || raw.length <= "op://".length) {
    return undefined;
  }
  return raw;
}

function parseTokenWrapper(source: object): string | undefined {
  const raw = nonEmptyString(source, "tokenWrapper");
  if (raw === undefined || !isAbsolute(raw)) return undefined;
  return raw;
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
  } catch {
    return {
      ok: false,
      kind: "config",
      reason: "The AC dial setting file is not valid JSON.",
    };
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      kind: "config",
      reason: "The AC dial setting must be a JSON object.",
    };
  }
  const homeAssistantUrl = parseHomeAssistantUrl(parsed);
  if (homeAssistantUrl === undefined) {
    return {
      ok: false,
      kind: "config",
      reason: "homeAssistantUrl must be an http or https URL.",
    };
  }
  const tokenWrapper = parseTokenWrapper(parsed);
  if (tokenWrapper === undefined) {
    return {
      ok: false,
      kind: "config",
      reason: "tokenWrapper must be an absolute path.",
    };
  }
  const roomName = nonEmptyString(parsed, "roomName");
  if (roomName === undefined) {
    return {
      ok: false,
      kind: "config",
      reason: "roomName must be a non-empty string.",
    };
  }
  const entity = parseAirConditionerField(parsed);
  if (!entity.ok) return entity;
  const tokenReference = parseTokenReference(parsed);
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
