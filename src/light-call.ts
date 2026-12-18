import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { decodeStrict } from "../scripts/strict-text.ts";
import { fetchHomeAssistantToken } from "./light-client.ts";
import { lightSettingPath, parseLightDialSetting } from "./light-setting.ts";
import type { LightDialSetting } from "./light-setting.ts";

type LightCallRefusal = {
  readonly ok: false;
  readonly causeCode:
    | "DOMAIN_LIGHT_SETTING_MISSING"
    | "DOMAIN_LIGHT_SETTING_INVALID"
    | "DOMAIN_LIGHT_TOKEN_UNAVAILABLE";
  readonly message: string;
};

type LightSettingLoaded =
  | { readonly ok: true; readonly setting: LightDialSetting }
  | LightCallRefusal;

type LightPrepared =
  | {
      readonly ok: true;
      readonly setting: LightDialSetting;
      readonly token: string;
    }
  | LightCallRefusal;

export async function loadLightSetting(
  environment: Readonly<Record<string, string | undefined>>,
): Promise<LightSettingLoaded> {
  const path = lightSettingPath(environment);
  if (path === undefined) {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_SETTING_MISSING",
      message: "No config home is set for light-dial.json.",
    };
  }
  const file = Bun.file(path);
  if (!(await file.exists())) {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_SETTING_MISSING",
      message: "No light-dial.json setting file exists.",
    };
  }
  const decoded = decodeStrict(await file.bytes());
  if (decoded.kind === "not-utf8") {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_SETTING_INVALID",
      message: "The Light dial setting file is not valid UTF-8 text.",
    };
  }
  const parsed = parseLightDialSetting(decoded.text);
  if (!parsed.ok) {
    switch (parsed.kind) {
      case "token":
        return {
          ok: false,
          causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
          message: parsed.reason,
        };
      case "setting":
        return {
          ok: false,
          causeCode: "DOMAIN_LIGHT_SETTING_INVALID",
          message: parsed.reason,
        };
      default: {
        const unexpected: never = parsed.kind satisfies never;
        throw new Error(`unexpected-setting-failure:${String(unexpected)}`);
      }
    }
  }
  return { ok: true, setting: parsed.setting };
}

export async function prepareLightCall(
  environment: Readonly<Record<string, string | undefined>>,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
): Promise<LightPrepared> {
  const loaded = await loadLightSetting(environment);
  if (!loaded.ok) return loaded;
  return fetchLightToken(programs, loaded.setting, parsePath);
}

export async function fetchLightToken(
  programs: ProgramsCapability,
  setting: LightDialSetting,
  parsePath: (value: string) => ParsedPath,
): Promise<LightPrepared> {
  const tokenResult = await fetchHomeAssistantToken(
    programs,
    setting,
    parsePath,
  );
  if (!tokenResult.ok) {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
      message: "Could not read the Home Assistant token from 1Password.",
    };
  }
  return { ok: true, setting, token: tokenResult.token };
}
