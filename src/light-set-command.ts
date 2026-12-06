import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { changing, commonCauses, station } from "agent-cli-kernel";
import { stateAddon } from "agent-cli-kernel/addons/state";
import { noEffects, noInput, stationWords } from "./command-defaults.ts";
import { maxBrightnessPercent, minBrightnessPercent } from "./light-brands.ts";
import { fetchLightToken, loadLightSetting } from "./light-call.ts";
import { lightCauseTable } from "./light-commands.ts";
import {
  lightSetCompletedMessage,
  lightSetEffect,
  lightSetEffects,
  lightSetFacts,
  lightSetUnconfirmedMessage,
  parseLightSetRequest,
  runLightSetRequest,
} from "./light-set-request.ts";
import type { LightSetRequest } from "./light-set-request.ts";
import { lightSetStateRoot } from "./light-setting.ts";
import type { LightDialSetting } from "./light-setting.ts";

type PreparedLightSet =
  | {
      readonly ok: true;
      readonly request: LightSetRequest;
      readonly setting: LightDialSetting;
      readonly token: string;
    }
  | {
      readonly ok: false;
      readonly causeCode:
        | "DOMAIN_LIGHT_REFUSED"
        | "DOMAIN_LIGHT_SETTING_MISSING"
        | "DOMAIN_LIGHT_SETTING_INVALID"
        | "DOMAIN_LIGHT_SET_UNAVAILABLE"
        | "DOMAIN_LIGHT_TOKEN_UNAVAILABLE";
      readonly message: string;
    };

async function prepareLightSet(
  options: {
    readonly brightness: number | undefined;
    readonly power: string | undefined;
  },
  environment: Readonly<Record<string, string | undefined>>,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
  hasStateHome: boolean,
): Promise<PreparedLightSet> {
  const request = parseLightSetRequest(options.brightness, options.power);
  if (request === undefined) {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_REFUSED",
      message:
        "Give either --brightness (1 to 100) or --power (on or off), not both.",
    };
  }
  const loaded = await loadLightSetting(environment);
  if (!loaded.ok) {
    return { ok: false, causeCode: loaded.causeCode, message: loaded.message };
  }
  if (!hasStateHome) {
    return {
      ok: false,
      causeCode: "DOMAIN_LIGHT_SET_UNAVAILABLE",
      message: "No state home is set for the light set record.",
    };
  }
  const fetched = await fetchLightToken(programs, loaded.setting, parsePath);
  if (!fetched.ok) {
    return {
      ok: false,
      causeCode: fetched.causeCode,
      message: fetched.message,
    };
  }
  return {
    ok: true,
    request,
    setting: fetched.setting,
    token: fetched.token,
  };
}

function outcomeRefusalCause(
  kind: string,
):
  | "DOMAIN_LIGHT_SET_HELD"
  | "DOMAIN_LIGHT_SET_UNRESOLVED"
  | "DOMAIN_LIGHT_SET_UNAVAILABLE" {
  if (kind === "held-lock") return "DOMAIN_LIGHT_SET_HELD";
  if (kind === "unresolved-case") return "DOMAIN_LIGHT_SET_UNRESOLVED";
  return "DOMAIN_LIGHT_SET_UNAVAILABLE";
}

function unconfirmedReason(
  result: Awaited<ReturnType<typeof runLightSetRequest>> | undefined,
): string {
  return result?.ok === false && result.kind === "refused"
    ? "refused the request"
    : "could not be reached or did not answer in time";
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
      deadlineSupported: true,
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
    capabilities: { programs: true, diagnostics: true },
    programStopCause: "DOMAIN_LIGHT_PROGRAM_STOP",
    effectClass: "external",
    effects: lightSetEffects,
    ifNoResult: state.addon.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_LIGHT_SET_HELD",
    unresolvedCaseCause: "DOMAIN_LIGHT_SET_UNRESOLVED",
    stations: [
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses,
        trigger:
          "Home Assistant accepted the requested brightness, on, or off change.",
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
          "The brightness, on, or off request was sent and Home Assistant did not confirm it, or the client gave up waiting.",
        repairAction:
          "Read the Room lights again with light read, then run light set again if they are not on, off, or at the level wanted.",
        guidance: {
          handoff: {
            owner: "human",
            reason:
              "The brightness, on, or off request was sent and Home Assistant did not confirm it.",
            inspect: [
              readLightsStep,
              {
                kind: "instruction",
                text: "Read the lights again, then run light set again if they are not on, off, or at the level wanted.",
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
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_PROGRAM_STOP",
        trigger: "The 1Password token wrapper was stopped by the deadline.",
        repairAction:
          "Check why the token wrapper hung, then run light set again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The token wrapper did not finish before the deadline.",
            inspect: [
              readLightsStep,
              {
                kind: "instruction",
                text: "Verify tokenWrapper in light-dial.json responds promptly, then run light set again.",
              },
            ],
          },
        },
        independentObservable: "streamdeck-playground.light-set:program-stop",
      }),
    ],
    run: async (input, context) => {
      context.diagnostics.record("light.set.start", {
        hasBrightness: input["--brightness"] !== undefined,
        power: input["--power"] ?? null,
      });
      const prepared = await prepareLightSet(
        {
          brightness: input["--brightness"],
          power: input["--power"],
        },
        environment,
        context.programs,
        parsePath,
        state.hasStateHome,
      );
      if (!prepared.ok) {
        context.diagnostics.record(
          "light.set.prepared",
          { ok: false, causeCode: prepared.causeCode },
          "warning",
        );
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: prepared.causeCode,
          },
          { message: prepared.message, data: null, effects: noEffects },
        );
      }
      const { request, setting, token } = prepared;
      const sent: {
        value?: Awaited<ReturnType<typeof runLightSetRequest>>;
      } = {};
      const outcome = await state.addon.transaction(
        context.state,
        {
          command: "streamdeck-playground.light-set",
          scope: {
            resources: setting.roomLights.map((light) => ({
              resource: "light",
              key: light.value,
            })),
          },
          facts: lightSetFacts(setting.roomName, request),
          supersedeUnresolved: true,
        },
        async (transaction) => {
          sent.value = await transaction.record(
            lightSetEffect(request),
            () => runLightSetRequest(setting, token, request),
            (result) => Promise.resolve(result.ok),
          );
        },
      );
      if (outcome.kind !== "ran") {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.light-set",
            causeCode: outcomeRefusalCause(outcome.kind),
          },
          {
            message: `Nothing was set: ${outcome.kind}.`,
            data: null,
            effects: noEffects,
          },
        );
      }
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
      const result = sent.value;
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
      return context.result(
        {
          commandIdentity: "streamdeck-playground.light-set",
          causeCode: "DOMAIN_LIGHT_SET_UNCONFIRMED",
        },
        {
          message: lightSetUnconfirmedMessage(
            request,
            unconfirmedReason(result),
          ),
          data: null,
          transaction: outcome.proof,
        },
      );
    },
  });
}
