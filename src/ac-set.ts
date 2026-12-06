import type { ParsedPath, ProgramsCapability } from "agent-cli-kernel";
import { changing, commonCauses, station } from "agent-cli-kernel";
import { fetchAcToken, loadAcConfig } from "./ac-call.ts";
import type { AcDialConfig } from "./ac-config.ts";
import { acCauseTable } from "./ac-read.ts";
import {
  acSetCompletedMessage,
  acSetFacts,
  acSetStep,
  acSetSteps,
  acSetUnconfirmedMessage,
  parseAcSetRequest,
  runAcSetRequest,
} from "./ac-set-request.ts";
import type { AcSetRequest } from "./ac-set-request.ts";
import { noEffects, noInput, stationWords } from "./command-defaults.ts";
import type { lightSetState } from "./light-set-command.ts";

type PreparedAcSet =
  | {
      readonly ok: true;
      readonly request: AcSetRequest;
      readonly config: AcDialConfig;
      readonly token: string;
    }
  | {
      readonly ok: false;
      readonly causeCode:
        | "DOMAIN_AC_REFUSED"
        | "DOMAIN_AC_SETTING_MISSING"
        | "DOMAIN_AC_SETTING_INVALID"
        | "DOMAIN_AC_ENTITY_MISSING"
        | "DOMAIN_AC_SET_UNAVAILABLE"
        | "DOMAIN_AC_TOKEN_UNAVAILABLE";
      readonly message: string;
    };

async function prepareAcSet(
  options: {
    readonly mode: string | undefined;
    readonly temperature: string | undefined;
  },
  environment: Readonly<Record<string, string | undefined>>,
  programs: ProgramsCapability,
  parsePath: (value: string) => ParsedPath,
  hasStateHome: boolean,
  signal: AbortSignal,
): Promise<PreparedAcSet> {
  const request = parseAcSetRequest(options.mode, options.temperature);
  if (request === undefined) {
    return {
      ok: false,
      causeCode: "DOMAIN_AC_REFUSED",
      message:
        "Give either --mode (cool or off) or --temperature (16 or higher), not both.",
    };
  }
  const loaded = await loadAcConfig(environment);
  if (!loaded.ok) {
    return { ok: false, causeCode: loaded.causeCode, message: loaded.message };
  }
  if (!hasStateHome) {
    return {
      ok: false,
      causeCode: "DOMAIN_AC_SET_UNAVAILABLE",
      message: "No state home is set for the AC set record.",
    };
  }
  const fetched = await fetchAcToken(
    programs,
    loaded.config,
    parsePath,
    signal,
  );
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
    config: fetched.config,
    token: fetched.token,
  };
}

function outcomeRefusalCause(
  kind: string,
):
  | "DOMAIN_AC_SET_HELD"
  | "DOMAIN_AC_SET_UNRESOLVED"
  | "DOMAIN_AC_SET_UNAVAILABLE" {
  if (kind === "held-lock") return "DOMAIN_AC_SET_HELD";
  if (kind === "unresolved-case") return "DOMAIN_AC_SET_UNRESOLVED";
  return "DOMAIN_AC_SET_UNAVAILABLE";
}

function unconfirmedReason(
  result: Awaited<ReturnType<typeof runAcSetRequest>> | undefined,
): string {
  return result?.ok === false && result.kind === "refused"
    ? "refused the request"
    : "could not be reached or did not answer in time";
}

const acReadStep = {
  kind: "command",
  command: "streamdeck-playground.ac-read",
  args: [],
} as const;

export function buildAcSet(
  environment: Readonly<Record<string, string | undefined>>,
  parsePath: (value: string) => ParsedPath,
  state: ReturnType<typeof lightSetState>,
) {
  return changing({
    identity: "streamdeck-playground.ac-set",
    route: ["ac", "set"],
    summary:
      "Switch the Air conditioner between cool and off, or set its Target temperature.",
    input: {
      ...noInput,
      deadlineSupported: true,
      options: [
        {
          name: "--mode",
          aliases: [],
          summary: "Switch the Air conditioner to cool or off.",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 3,
            maxLength: 4,
            choices: ["cool", "off"],
            pattern: null,
          },
        },
        {
          name: "--temperature",
          aliases: [],
          summary:
            "Target cooling temperature in degrees Celsius, at least 16.",
          required: false,
          repeatable: false,
          value: {
            kind: "string",
            minLength: 1,
            maxLength: 16,
            choices: null,
            pattern: "^[0-9]+(\\.[0-9]+)?$",
          },
        },
      ],
    },
    capabilities: { programs: true, diagnostics: true },
    effectClass: "external",
    effects: acSetSteps,
    ifNoResult: state.addon.descriptor.ifNoResult,
    heldLockCause: "DOMAIN_AC_SET_HELD",
    unresolvedCaseCause: "DOMAIN_AC_SET_UNRESOLVED",
    stations: [
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses,
        trigger: "Home Assistant accepted the requested mode or temperature.",
        repairAction: null,
        guidance: { next: { kind: "done" } },
        independentObservable: "streamdeck-playground.ac-set:updated",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_SETTING_MISSING",
        trigger: "No light-dial.json setting file exists under config home.",
        repairAction:
          "Create light-dial.json under your config home from fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Create light-dial.json under XDG_CONFIG_HOME/my-agent-dojo/streamdeck-playground/.",
          },
        },
        independentObservable: "streamdeck-playground.ac-set:setting-missing",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_SETTING_INVALID",
        trigger: "The light-dial.json setting file is malformed.",
        repairAction:
          "Fix the invalid field in light-dial.json to match fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Edit light-dial.json so every field is valid, then run ac set again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-set:setting-invalid",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_ENTITY_MISSING",
        trigger: "No airConditioner entity id is set in light-dial.json.",
        repairAction:
          "Add airConditioner with a climate. entity id to light-dial.json, matching fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Add airConditioner to light-dial.json, then run ac set again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-set:entity-missing",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_TOKEN_UNAVAILABLE",
        trigger: "The 1Password token wrapper failed or returned no token.",
        repairAction:
          "Check tokenWrapper and tokenReference in light-dial.json and sign in to 1Password.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify 1Password token access, then run ac set again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-set:token-unavailable",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_REFUSED",
        trigger:
          "Neither --mode nor --temperature was given, both were given, or --temperature was below 16.",
        repairAction:
          "Give either --mode (cool or off) or --temperature (16 or higher), not both.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Run ac set again with either --mode or --temperature.",
          },
        },
        independentObservable: "streamdeck-playground.ac-set:refused",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_SET_UNCONFIRMED",
        trigger:
          "The request was sent and Home Assistant did not confirm it, or the client gave up waiting.",
        repairAction:
          "Read the Air conditioner again with ac read, then run ac set again if needed.",
        guidance: {
          handoff: {
            owner: "human",
            reason:
              "The request was sent and Home Assistant did not confirm it.",
            inspect: [
              acReadStep,
              {
                kind: "instruction",
                text: "Read the Air conditioner again, then run ac set again if needed.",
              },
            ],
          },
        },
        independentObservable: "streamdeck-playground.ac-set:unconfirmed",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_SET_HELD",
        trigger: "Another ac set for this Air conditioner is running.",
        repairAction: "Wait for that ac set to end, then set again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "Another ac set for this Air conditioner is running.",
            inspect: [acReadStep],
          },
        },
        independentObservable: "streamdeck-playground.ac-set:held",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_SET_UNRESOLVED",
        trigger:
          "An earlier ac set for this Air conditioner never finished and could not be superseded.",
        repairAction:
          "Read the Air conditioner with ac read, then check its state by hand.",
        guidance: {
          handoff: {
            owner: "human",
            reason:
              "An earlier ac set for this Air conditioner never finished.",
            inspect: [acReadStep],
          },
        },
        independentObservable: "streamdeck-playground.ac-set:unresolved",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "DOMAIN_AC_SET_UNAVAILABLE",
        trigger: "The ac set record cannot take a change.",
        repairAction:
          "Set XDG_STATE_HOME or HOME so the ac set record has a folder, then set again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The ac set record cannot take a change.",
            inspect: [acReadStep],
          },
        },
        independentObservable: "streamdeck-playground.ac-set:unavailable",
      }),
    ],
    run: async (input, context) => {
      context.diagnostics.record("ac.set.start", {
        mode: input["--mode"] ?? null,
        hasTemperature: input["--temperature"] !== undefined,
      });
      const prepared = await prepareAcSet(
        {
          mode: input["--mode"],
          temperature: input["--temperature"],
        },
        environment,
        context.programs,
        parsePath,
        state.hasStateHome,
        context.signal,
      );
      if (!prepared.ok) {
        context.diagnostics.record(
          "ac.set.prepared",
          { ok: false, causeCode: prepared.causeCode },
          "warning",
        );
        return context.result(
          {
            commandIdentity: "streamdeck-playground.ac-set",
            causeCode: prepared.causeCode,
          },
          { message: prepared.message, data: null, effects: noEffects },
        );
      }
      const { request, config, token } = prepared;
      const sent: {
        value?: Awaited<ReturnType<typeof runAcSetRequest>>;
      } = {};
      const outcome = await state.addon.transaction(
        context.state,
        {
          command: "streamdeck-playground.ac-set",
          scope: {
            resources: [
              {
                resource: "ac",
                key: config.airConditioner.value,
              },
            ],
          },
          facts: acSetFacts(config.roomName, request),
          supersedeUnresolved: true,
        },
        async (transaction) => {
          sent.value = await transaction.record(
            acSetStep(request),
            () => runAcSetRequest(config, token, request, context.signal),
            (result) => Promise.resolve(result.ok),
          );
        },
      );
      if (outcome.kind !== "ran") {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.ac-set",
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
            commandIdentity: "streamdeck-playground.ac-set",
            causeCode: "DOMAIN_AC_SET_UNAVAILABLE",
          },
          {
            message: "Nothing was set: the ac set record took no change.",
            data: null,
            effects: noEffects,
          },
        );
      }
      const result = sent.value;
      if (outcome.proof.transactionState === "completed" && result?.ok) {
        return context.result(
          {
            commandIdentity: "streamdeck-playground.ac-set",
            causeCode: "SUCCESS_COMPLETED" satisfies keyof typeof commonCauses,
          },
          {
            message: acSetCompletedMessage(request),
            data: result.output,
            transaction: outcome.proof,
          },
        );
      }
      return context.result(
        {
          commandIdentity: "streamdeck-playground.ac-set",
          causeCode: "DOMAIN_AC_SET_UNCONFIRMED",
        },
        {
          message: acSetUnconfirmedMessage(request, unconfirmedReason(result)),
          data: null,
          transaction: outcome.proof,
        },
      );
    },
  });
}
