import type { CauseTable, ParsedPath } from "agent-cli-kernel";
import { command, commonCauses, station } from "agent-cli-kernel";
import {
  handoffRow,
  noEffects,
  noInput,
  refusedRow,
  stationWords,
  succeeded,
} from "./command-defaults.ts";
import { prepareLightCall } from "./light-call.ts";
import { readRoomLights } from "./light-client.ts";

export const lightCauses = {
  DOMAIN_LIGHT_SETTING_MISSING: refusedRow,
  DOMAIN_LIGHT_SETTING_INVALID: refusedRow,
  DOMAIN_LIGHT_TOKEN_UNAVAILABLE: refusedRow,
  DOMAIN_LIGHT_UNREACHABLE: refusedRow,
  DOMAIN_LIGHT_REFUSED: refusedRow,
  DOMAIN_LIGHT_SET_HELD: handoffRow,
  DOMAIN_LIGHT_SET_UNRESOLVED: handoffRow,
  DOMAIN_LIGHT_SET_UNAVAILABLE: handoffRow,
  DOMAIN_LIGHT_SET_UNCONFIRMED: {
    ...handoffRow,
    outcome: "failed",
    transactionState: "unknown",
  },
  DOMAIN_LIGHT_PROGRAM_STOP: {
    ...handoffRow,
    outcome: "failed",
    transactionState: "unchanged",
  },
} as const satisfies CauseTable;

export const lightCauseTable = {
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
    input: {
      ...noInput,
      deadlineSupported: true,
    },
    capabilities: { programs: true, diagnostics: true },
    programStopCause: "DOMAIN_LIGHT_PROGRAM_STOP",
    stations: [
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: succeeded,
        trigger: "Home Assistant returned the state of every Room light.",
        repairAction: null,
        guidance: {
          next: {
            kind: "instruction",
            text: "If the level is not the one wanted, run light set with the brightness wanted.",
          },
        },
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
      station(lightCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_PROGRAM_STOP",
        trigger: "The 1Password token wrapper was stopped by the deadline.",
        repairAction:
          "Check why the token wrapper hung, then run light read again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The token wrapper did not finish before the deadline.",
            inspect: [
              {
                kind: "instruction",
                text: "Verify tokenWrapper in light-dial.json responds promptly, then run light read again.",
              },
            ],
          },
        },
        independentObservable: "streamdeck-playground.light-read:program-stop",
      }),
    ],
    run: async (_input, context) => {
      context.diagnostics.record("light.read.start", {});
      const prepared = await prepareLightCall(
        environment,
        context.programs,
        parsePath,
      );
      if (!prepared.ok) {
        context.diagnostics.record(
          "light.read.prepared",
          { ok: false, causeCode: prepared.causeCode },
          "warning",
        );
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
        context.diagnostics.record(
          "light.read.result",
          { ok: false, causeCode },
          "warning",
        );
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
      context.diagnostics.record("light.read.result", {
        ok: true,
        power: reading.output.power,
      });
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
