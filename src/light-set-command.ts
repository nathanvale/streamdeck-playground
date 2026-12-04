import type { ParsedPath } from "agent-cli-kernel";
import { changing, commonCauses, station } from "agent-cli-kernel";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { noEffects, noInput, stationWords } from "./command-defaults.ts";
import {
  brightnessPercent,
  maxBrightnessPercent,
  minBrightnessPercent,
} from "./light-brands.ts";
import type { BrightnessPercent } from "./light-brands.ts";
import { fetchLightToken, loadLightSetting } from "./light-call.ts";
import {
  setRoomLightsBrightness,
  turnRoomLightsOff,
  turnRoomLightsOn,
} from "./light-client.ts";
import { lightCauseTable } from "./light-commands.ts";
import { lightSetStateRoot } from "./light-setting.ts";
import type { LightDialSetting } from "./light-setting.ts";

type LightSetRequest =
  | { readonly kind: "brightness"; readonly brightness: BrightnessPercent }
  | { readonly kind: "power"; readonly power: "on" | "off" };

function parseLightSetRequest(
  rawBrightness: number | undefined,
  rawPower: string | undefined,
): LightSetRequest | undefined {
  if (rawBrightness !== undefined && rawPower !== undefined) return undefined;
  if (rawBrightness !== undefined) {
    const target = brightnessPercent(rawBrightness);
    return target.ok
      ? { kind: "brightness", brightness: target.value }
      : undefined;
  }
  if (rawPower === "on" || rawPower === "off") {
    return { kind: "power", power: rawPower };
  }
  return undefined;
}

function lightSetEffect(
  request: LightSetRequest,
): "light.turn_on" | "light.turn_off" {
  return request.kind === "power" && request.power === "off"
    ? "light.turn_off"
    : "light.turn_on";
}

function runLightSetRequest(
  setting: LightDialSetting,
  token: string,
  request: LightSetRequest,
) {
  switch (request.kind) {
    case "brightness":
      return setRoomLightsBrightness(setting, token, request.brightness);
    case "power":
      return request.power === "off"
        ? turnRoomLightsOff(setting, token)
        : turnRoomLightsOn(setting, token);
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

function lightSetCompletedMessage(request: LightSetRequest): string {
  switch (request.kind) {
    case "brightness":
      return `Set brightness to ${String(request.brightness.value)}%.`;
    case "power":
      return request.power === "off"
        ? "Switched the Room lights off."
        : "Switched the Room lights on.";
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

function lightSetUnconfirmedMessage(
  request: LightSetRequest,
  how: string,
): string {
  switch (request.kind) {
    case "brightness":
      return `Sent brightness ${String(request.brightness.value)}% to the Room lights; Home Assistant ${how}, so the outcome is unknown.`;
    case "power":
      return `Sent ${request.power} to the Room lights; Home Assistant ${how}, so the outcome is unknown.`;
    default: {
      const unexpected: never = request satisfies never;
      throw new Error(`unexpected-request:${String(unexpected)}`);
    }
  }
}

const lightReadIdentity = "streamdeck-playground.light-read";
const neverCreatableStateRoot = "/dev/null/streamdeck-playground-light-set";

export function lightSetState(
  environment: Readonly<Record<string, string | undefined>>,
) {
  const root = lightSetStateRoot(environment);
  return {
    hasStateHome: root !== undefined,
    addon: stateAddon({
      root: root ?? neverCreatableStateRoot,
      report: lightReadIdentity,
    }),
  };
}

const readLightsStep = {
  kind: "command",
  command: lightReadIdentity,
  args: [],
} as const;

export function buildLightSet(
  environment: Readonly<Record<string, string | undefined>>,
  parsePath: (value: string) => ParsedPath,
  state: ReturnType<typeof lightSetState>,
) {
  return changing({
    identity: "streamdeck-playground.light-set",
    route: ["light", "set"],
    summary:
      "Set the Room lights to an absolute brightness percentage from 1 to 100, or switch them on or off.",
    input: {
      ...noInput,
      options: [
        {
          name: "--brightness",
          aliases: [],
          summary: "Absolute brightness percentage from 1 to 100.",
          required: false,
          repeatable: false,
          value: {
            kind: "integer",
            minimum: minBrightnessPercent,
            maximum: maxBrightnessPercent,
          },
        },
        {
          name: "--power",
          aliases: [],
          summary:
            "Switch the Room lights on (restoring last level and colour) or off.",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 2,
            maxLength: 3,
            choices: ["on", "off"],
            pattern: null,
          },
        },
      ],
    },
    capabilities: { programs: true },
    effectClass: "external",
    effects: ["light.turn_on", "light.turn_off"],
    ifNoResult: state.addon.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_LIGHT_SET_HELD",
    unresolvedCaseCause: "DOMAIN_LIGHT_SET_UNRESOLVED",
    stations: [
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses,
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
        causeCode: "DOMAIN_LIGHT_REFUSED",
        trigger:
          "Neither --brightness nor --power was given, or both were given together.",
        repairAction:
          "Give either --brightness (1 to 100) or --power (on or off), not both.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Run light set again with either --brightness or --power.",
          },
        },
        independentObservable: "streamdeck-playground.light-set:refused",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SET_UNCONFIRMED",
        trigger:
          "The brightness request was sent and Home Assistant did not confirm it, or the client gave up waiting.",
        repairAction:
          "Read the Room lights again with light read, then set the brightness again if the level is not the one wanted.",
        guidance: {
          handoff: {
            owner: "human",
            reason:
              "The brightness request was sent and Home Assistant did not confirm it.",
            inspect: [
              readLightsStep,
              {
                kind: "instruction",
                text: "Read the lights again, then set the brightness again if the level is not the one wanted.",
              },
            ],
          },
        },
        independentObservable: "streamdeck-playground.light-set:unconfirmed",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SET_HELD",
        trigger: "Another light set for these Room lights is running.",
        repairAction: "Wait for that light set to end, then set again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "Another light set for these Room lights is running.",
            inspect: [readLightsStep],
          },
        },
        independentObservable: "streamdeck-playground.light-set:held",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SET_UNRESOLVED",
        trigger:
          "An earlier light set for these Room lights never finished and could not be superseded.",
        repairAction:
          "Read the Room lights with light read, then check the level by hand.",
        guidance: {
          handoff: {
            owner: "human",
            reason:
              "An earlier light set for these Room lights never finished.",
            inspect: [readLightsStep],
          },
        },
        independentObservable: "streamdeck-playground.light-set:unresolved",
      }),
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SET_UNAVAILABLE",
        trigger: "The light set record cannot take a change.",
        repairAction:
          "Set XDG_STATE_HOME or HOME so the light set record has a folder, then set again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The light set record cannot take a change.",
            inspect: [readLightsStep],
          },
        },
        independentObservable: "streamdeck-playground.light-set:unavailable",
      }),
    ],
    run: async (input, context) => {
      const request = parseLightSetRequest(
        input["--brightness"],
        input["--power"],
      );
      if (request === undefined) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "DOMAIN_LIGHT_REFUSED",
          },
          {
            message:
              "Give either --brightness (1 to 100) or --power (on or off), not both.",
            data: null,
            effects: noEffects,
          },
        );
      }
      const loaded = await loadLightSetting(environment);
      if (!loaded.ok) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: loaded.causeCode,
          },
          { message: loaded.message, data: null, effects: noEffects },
        );
      }
      if (!state.hasStateHome) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "DOMAIN_LIGHT_SET_UNAVAILABLE",
          },
          {
            message: "No state home is set for the light set record.",
            data: null,
            effects: noEffects,
          },
        );
      }
      const prepared = await fetchLightToken(
        context.programs,
        loaded.setting,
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
      const { setting, token } = prepared;
      const lights = setting.roomLights.map((light) => light.value);
      const sent: {
        value?: Awaited<ReturnType<typeof runLightSetRequest>>;
      } = {};
      const effectName = lightSetEffect(request);
      const facts =
        request.kind === "brightness"
          ? {
              roomName: setting.roomName,
              brightnessPercent: request.brightness.value,
            }
          : { roomName: setting.roomName, power: request.power };
      const outcome = await state.addon.transaction(
        context.state,
        {
          command: "streamdeck-playground.light-set",
          scope: {
            resources: lights.map((key) => ({ resource: "light", key })),
          },
          facts,
          supersedeUnresolved: true,
        },
        async (transaction) => {
          sent.value = await transaction.record(
            effectName,
            () => runLightSetRequest(setting, token, request),
            (result) => Promise.resolve(result.ok),
          );
        },
      );
      if (outcome.kind !== "ran") {
        const causeCode =
          outcome.kind === "held-lock"
            ? "DOMAIN_LIGHT_SET_HELD"
            : outcome.kind === "unresolved-case"
              ? "DOMAIN_LIGHT_SET_UNRESOLVED"
              : "DOMAIN_LIGHT_SET_UNAVAILABLE";
        return context.result(
          { commandIdentity: "streamdeck-playground.light-set", causeCode },
          {
            message: `Nothing was set: ${outcome.kind}.`,
            data: null,
            effects: noEffects,
          },
        );
      }
      const result = sent.value;
      if (outcome.proof.transactionState === "unchanged") {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "DOMAIN_LIGHT_SET_UNAVAILABLE",
          },
          {
            message: "Nothing was set: the light set record took no change.",
            data: null,
            effects: noEffects,
          },
        );
      }
      if (outcome.proof.transactionState === "completed" && result?.ok) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses,
          },
          {
            message: lightSetCompletedMessage(request),
            data: result.output,
            transaction: outcome.proof,
          },
        );
      }
      const how =
        result?.ok === false && result.kind === "refused"
          ? "refused the request"
          : "could not be reached or did not answer in time";
      return context.result(
        {
          commandIdentity: "streamdeck-playground.light-set",
          causeCode: "DOMAIN_LIGHT_SET_UNCONFIRMED",
        },
        {
          message: lightSetUnconfirmedMessage(request, how),
          data: null,
          transaction: outcome.proof,
        },
      );
    },
  });
}
