import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { decodeStrict } from "../scripts/strict-text.ts";
import { fetchAcHomeAssistantToken } from "./ac-client.ts";
import { acConfigPath, parseAcDialConfig } from "./ac-config.ts";
import type { AcDialConfig } from "./ac-config.ts";

type AcCallRefusal = {
  readonly ok: false;
  readonly causeCode:
    | "DOMAIN_AC_SETTING_MISSING"
    | "DOMAIN_AC_SETTING_INVALID"
    | "DOMAIN_AC_ENTITY_MISSING"
    | "DOMAIN_AC_TOKEN_UNAVAILABLE";
  readonly message: string;
};

type AcConfigLoaded =
  | { readonly ok: true; readonly config: AcDialConfig }
  | AcCallRefusal;

type AcPrepared =
  | {
      readonly ok: true;
      readonly config: AcDialConfig;
      readonly token: string;
    }
  | AcCallRefusal;

export async function loadAcConfig(
  environment: Readonly<Record<string, string | undefined>>,
): Promise<AcConfigLoaded> {
  const path = acConfigPath(environment);
  if (path === undefined) {
    return {
      ok: false,
      causeCode: "DOMAIN_AC_SETTING_MISSING",
      message: "No config home is set for light-dial.json.",
    };
  }
  const file = Bun.file(path);
  if (!(await file.exists())) {
    return {
      ok: false,
      causeCode: "DOMAIN_AC_SETTING_MISSING",
      message: "No light-dial.json setting file exists.",
    };
  }
  const decoded = decodeStrict(await file.bytes());
  if (decoded.kind === "not-utf8") {
    return {
      ok: false,
      causeCode: "DOMAIN_AC_SETTING_INVALID",
      message: "The AC dial setting file is not valid UTF-8 text.",
    };
  }
  const parsed = parseAcDialConfig(decoded.text);
  if (!parsed.ok) {
    switch (parsed.kind) {
      case "token":
        return {
          ok: false,
          causeCode: "DOMAIN_AC_TOKEN_UNAVAILABLE",
          message: parsed.reason,
        };
      case "missingEntity":
        return {
          ok: false,
          causeCode: "DOMAIN_AC_ENTITY_MISSING",
          message: parsed.reason,
        };
      case "config":
        return {
          ok: false,
          causeCode: "DOMAIN_AC_SETTING_INVALID",
          message: parsed.reason,
        };
      default: {
        const unexpected: never = parsed.kind satisfies never;
        throw new Error(`unexpected-config-failure:${String(unexpected)}`);
      }
    }
  }
  return { ok: true, config: parsed.config };
}

export async function fetchAcToken(
  programs: ProgramsCapability,
  config: AcDialConfig,
  parsePath: (value: string) => ParsedPath,
  signal: AbortSignal,
): Promise<AcPrepared> {
  const tokenResult = await fetchAcHomeAssistantToken(
    programs,
    config,
    parsePath,
    signal,
  );
  if (!tokenResult.ok) {
    return {
      ok: false,
      causeCode: "DOMAIN_AC_TOKEN_UNAVAILABLE",
      message: "Could not read the Home Assistant token from 1Password.",
    };
  }
  return { ok: true, config, token: tokenResult.token };
}

export async function prepareAcCall(
  environment: Readonly<Record<string, string | undefined>>,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
  signal: AbortSignal,
): Promise<AcPrepared> {
  const loaded = await loadAcConfig(environment);
  if (!loaded.ok) return loaded;
  return fetchAcToken(programs, loaded.config, parsePath, signal);
}
