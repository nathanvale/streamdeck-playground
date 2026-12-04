import type {
  CauseTable,
  ParsedPath,
  ProgramsCapability,
} from "agent-cli-kernel";
import { command, commonCauses, station } from "agent-cli-kernel";
import {
  noEffects,
  noInput,
  refusedRow,
  stationWords,
  succeeded,
} from "./command-defaults.ts";
import {
  brightnessPercent,
  maxBrightnessPercent,
  minBrightnessPercent,
} from "./light-brands.ts";
import {
  fetchHomeAssistantToken,
  readRoomLights,
  setRoomLightsBrightness,
} from "./light-client.ts";
import { lightSettingPath, parseLightDialSetting } from "./light-setting.ts";
import type { LightDialSetting } from "./light-setting.ts";

export const lightCauses = {
  DOMAIN_LIGHT_SETTING_MISSING: refusedRow,
  DOMAIN_LIGHT_SETTING_INVALID: refusedRow,
  DOMAIN_LIGHT_TOKEN_UNAVAILABLE: refusedRow,
  DOMAIN_LIGHT_UNREACHABLE: refusedRow,
  DOMAIN_LIGHT_REFUSED: refusedRow,
} as const satisfies CauseTable;

type LightPrepared =
  | {
      readonly ok: true;
      readonly setting: LightDialSetting;
      readonly token: string;
    }
  | {
      readonly ok: false;
      readonly causeCode:
        | "DOMAIN_LIGHT_SETTING_MISSING"
        | "DOMAIN_LIGHT_SETTING_INVALID"
        | "DOMAIN_LIGHT_TOKEN_UNAVAILABLE";
      readonly message: string;
    };

async function prepareLightCall(
  environment: Readonly<Record<string, string | undefined>>,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
): Promise<LightPrepared> {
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
  const parsed = parseLightDialSetting(await file.text());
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
  const tokenResult = await fetchHomeAssistantToken(
    programs,
    parsed.setting,
    parsePath,
  );
  if (!tokenResult.ok) {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
      message: "Could not read the Home Assistant token from 1Password.",
    };
  }
  return { ok: true, setting: parsed.setting, token: tokenResult.token };
}

const lightCauseTable = {
  ...commonCauses,
  ...lightCauses,
} as const satisfies CauseTable;

export function buildLightRead(
  environment: Readonly<Record<string, string | undefined>>,
  parsePath: (value: string) => ParsedPath,
) {
  return command({
    identity: "streamdeck-playground.light-read",
    route: ["light", "read"],
    summary: "Read the Room lights state from Home Assistant as JSON.",
    input: noInput,
    capabilities: { programs: true },
    stations: [
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: succeeded,
        trigger: "Home Assistant returned the state of every Room light.",
        repairAction: null,
        guidance: { next: { kind: "done" } },
        independentObservable: "streamdeck-playground.light-read:printed",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_SETTING_MISSING",
        trigger: "No light-dial.json setting file exists under config home.",
        repairAction:
          "Create light-dial.json under your config home from fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Create light-dial.json under XDG_CONFIG_HOME/my-agent-dojo/streamdeck-playground/.",
          },
        },
        independentObservable:
          "streamdeck-playground.light-read:setting-missing",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_SETTING_INVALID",
        trigger: "The light-dial.json setting file is malformed.",
        repairAction:
          "Fix the invalid field in light-dial.json to match fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Edit light-dial.json so every field is valid, then run light read again.",
          },
        },
        independentObservable:
          "streamdeck-playground.light-read:setting-invalid",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
        trigger: "The 1Password token wrapper failed or returned no token.",
        repairAction:
          "Check tokenWrapper and tokenReference in light-dial.json and sign in to 1Password.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify 1Password token access, then run light read again.",
          },
        },
        independentObservable:
          "streamdeck-playground.light-read:token-unavailable",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_UNREACHABLE",
        trigger: "Home Assistant could not be reached over the network.",
        repairAction:
          "Check that Home Assistant is running and reachable at the URL in light-dial.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Restore Home Assistant connectivity, then run light read again.",
          },
        },
        independentObservable: "streamdeck-playground.light-read:unreachable",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_REFUSED",
        trigger: "Home Assistant refused the request or returned invalid data.",
        repairAction:
          "Check the Home Assistant token and roomLights entity ids in light-dial.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify Home Assistant permissions and entity ids, then run light read again.",
          },
        },
        independentObservable: "streamdeck-playground.light-read:refused",
      }),
    ],
    run: async (_input, context) => {
      const prepared = await prepareLightCall(
        environment,
        context.programs,
        parsePath,
      );
      if (!prepared.ok) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-read",
            causeCode: prepared.causeCode,
          },
          { message: prepared.message, data: null, effects: noEffects },
        );
      }
      const reading = await readRoomLights(prepared.setting, prepared.token);
      if (!reading.ok) {
        const causeCode =
          reading.kind === "unreachable"
            ? "DOMAIN_LIGHT_UNREACHABLE"
            : "DOMAIN_LIGHT_REFUSED";
        return context.result(
          { commandIdentity: "streamdeck-playground.light-read", causeCode },
          {
            message:
              reading.kind === "unreachable"
                ? "Home Assistant could not be reached."
                : "Home Assistant refused the light read request.",
            data: null,
            effects: noEffects,
          },
        );
      }
      const summary =
        reading.output.power === "off"
          ? "Off."
          : `${String(reading.output.brightnessPercent)}%.`;
      return context.result(
        {
          commandIdentity: "streamdeck-playground.light-read",
          causeCode: succeeded,
        },
        { message: summary, data: reading.output, effects: noEffects },
      );
    },
  });
}

export function buildLightSet(
  environment: Readonly<Record<string, string | undefined>>,
  parsePath: (value: string) => ParsedPath,
) {
  return command({
    identity: "streamdeck-playground.light-set",
    route: ["light", "set"],
    summary:
      "Set the Room lights to an absolute brightness percentage from 1 to 100.",
    input: {
      ...noInput,
      options: [
        {
          name: "--brightness",
          aliases: [],
          summary: "Absolute brightness percentage from 1 to 100.",
          required: true,
          repeatable: false,
          value: {
            kind: "integer",
            minimum: minBrightnessPercent,
            maximum: maxBrightnessPercent,
          },
        },
      ],
    },
    capabilities: { programs: true },
    stations: [
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: succeeded,
        trigger: "Home Assistant accepted the new brightness percentage.",
        repairAction: null,
        guidance: { next: { kind: "done" } },
        independentObservable: "streamdeck-playground.light-set:updated",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SETTING_MISSING",
        trigger: "No light-dial.json setting file exists under config home.",
        repairAction:
          "Create light-dial.json under your config home from fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Create light-dial.json under XDG_CONFIG_HOME/my-agent-dojo/streamdeck-playground/.",
          },
        },
        independentObservable:
          "streamdeck-playground.light-set:setting-missing",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SETTING_INVALID",
        trigger: "The light-dial.json setting file is malformed.",
        repairAction:
          "Fix the invalid field in light-dial.json to match fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Edit light-dial.json so every field is valid, then run light set again.",
          },
        },
        independentObservable:
          "streamdeck-playground.light-set:setting-invalid",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
        trigger: "The 1Password token wrapper failed or returned no token.",
        repairAction:
          "Check tokenWrapper and tokenReference in light-dial.json and sign in to 1Password.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify 1Password token access, then run light set again.",
          },
        },
        independentObservable:
          "streamdeck-playground.light-set:token-unavailable",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_UNREACHABLE",
        trigger: "Home Assistant could not be reached over the network.",
        repairAction:
          "Check that Home Assistant is running and reachable at the URL in light-dial.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Restore Home Assistant connectivity, then run light set again.",
          },
        },
        independentObservable: "streamdeck-playground.light-set:unreachable",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_REFUSED",
        trigger: "Home Assistant refused the light update request.",
        repairAction:
          "Check the Home Assistant token and roomLights entity ids in light-dial.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify Home Assistant permissions and entity ids, then run light set again.",
          },
        },
        independentObservable: "streamdeck-playground.light-set:refused",
      }),
    ],
    run: async (input, context) => {
      const target = brightnessPercent(input["--brightness"]);
      if (!target.ok) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "DOMAIN_LIGHT_REFUSED",
          },
          {
            message: "Brightness must be an integer from 1 to 100.",
            data: null,
            effects: noEffects,
          },
        );
      }
      const prepared = await prepareLightCall(
        environment,
        context.programs,
        parsePath,
      );
      if (!prepared.ok) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: prepared.causeCode,
          },
          { message: prepared.message, data: null, effects: noEffects },
        );
      }
      const updated = await setRoomLightsBrightness(
        prepared.setting,
        prepared.token,
        target.value,
      );
      if (!updated.ok) {
        const causeCode =
          updated.kind === "unreachable"
            ? "DOMAIN_LIGHT_UNREACHABLE"
            : "DOMAIN_LIGHT_REFUSED";
        return context.result(
          { commandIdentity: "streamdeck-playground.light-set", causeCode },
          {
            message:
              updated.kind === "unreachable"
                ? "Home Assistant could not be reached."
                : "Home Assistant refused the light set request.",
            data: null,
            effects: noEffects,
          },
        );
      }
      return context.result(
        {
          commandIdentity: "streamdeck-playground.light-set",
          causeCode: succeeded,
        },
        {
          message: `Set brightness to ${String(target.value.value)}%.`,
          data: updated.output,
          effects: noEffects,
        },
      );
    },
  });
}
