import { xdgBaseFolder } from "agent-cli-kernel/xdg-base";
import { isAbsolute, join } from "node:path";
import { lightEntityId } from "./light-brands.ts";
import type { LightEntityId } from "./light-brands.ts";

export type LightDialSetting = {
  readonly homeAssistantUrl: string;
  readonly tokenReference: string;
  readonly tokenWrapper: string;
  readonly roomName: string;
  readonly roomLights: readonly [LightEntityId, ...LightEntityId[]];
};

type LightSettingParseResult =
  | { readonly ok: true; readonly setting: LightDialSetting }
  | {
      readonly ok: false;
      readonly kind: "setting" | "token";
      readonly reason: string;
    };

export function lightSettingPath(
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const configHome = xdgBaseFolder(environment, "config");
  if (configHome === undefined) return undefined;
  return join(
    configHome,
    "my-agent-dojo",
    "streamdeck-playground",
    "light-dial.json",
  );
}

export function lightSetStateRoot(
  environment: Readonly<Record<string, string | undefined>>,
): string | undefined {
  const stateHome = xdgBaseFolder(environment, "state");
  if (stateHome === undefined) return undefined;
  return join(stateHome, "my-agent-dojo", "streamdeck-playground", "light-set");
}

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
  const parsed = URL.parse(raw);
  if (parsed === null) return undefined;
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  return raw.replace(/\/+$/, "");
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

function parseRoomLights(
  source: object,
): readonly [LightEntityId, ...LightEntityId[]] | undefined {
  const raw: unknown = Reflect.get(source, "roomLights");
  if (!Array.isArray(raw) || raw.length === 0) return undefined;
  const seen = new Set<string>();
  const parsed: LightEntityId[] = [];
  for (const entry of raw) {
    if (typeof entry !== "string") return undefined;
    const branded = lightEntityId(entry);
    if (!branded.ok || seen.has(branded.value.value)) return undefined;
    seen.add(branded.value.value);
    parsed.push(branded.value);
  }
  const [first, ...rest] = parsed;
  if (first === undefined) return undefined;
  return Object.freeze([first, ...rest]);
}

export function parseLightDialSetting(text: string): LightSettingParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    if (error instanceof SyntaxError) {
      return {
        ok: false,
        kind: "setting",
        reason: "The Light dial setting file is not valid JSON.",
      };
    }
    throw error;
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return {
      ok: false,
      kind: "setting",
      reason: "The Light dial setting must be a JSON object.",
    };
  }
  const homeAssistantUrl = parseHomeAssistantUrl(parsed);
  if (homeAssistantUrl === undefined) {
    return {
      ok: false,
      kind: "setting",
      reason: "homeAssistantUrl must be an http or https URL.",
    };
  }
  const tokenWrapper = parseTokenWrapper(parsed);
  if (tokenWrapper === undefined) {
    return {
      ok: false,
      kind: "setting",
      reason: "tokenWrapper must be an absolute path.",
    };
  }
  const roomName = nonEmptyString(parsed, "roomName");
  if (roomName === undefined) {
    return {
      ok: false,
      kind: "setting",
      reason: "roomName must be a non-empty string.",
    };
  }
  const roomLights = parseRoomLights(parsed);
  if (roomLights === undefined) {
    return {
      ok: false,
      kind: "setting",
      reason: "roomLights must be a non-empty list of unique light entity ids.",
    };
  }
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
    setting: Object.freeze({
      homeAssistantUrl,
      tokenReference,
      tokenWrapper,
      roomName,
      roomLights,
    }),
  };
}
