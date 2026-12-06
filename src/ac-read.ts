import type { CauseTable, ParsedPath } from "agent-cli-kernel";
import { command, commonCauses, station } from "agent-cli-kernel";
import { prepareAcCall } from "./ac-call.ts";
import { readAirConditioner } from "./ac-client.ts";
import {
  handoffRow,
  noEffects,
  noInput,
  refusedRow,
  stationWords,
  succeeded,
} from "./command-defaults.ts";

export const acCauses = {
  DOMAIN_AC_SETTING_MISSING: refusedRow,
  DOMAIN_AC_SETTING_INVALID: refusedRow,
  DOMAIN_AC_ENTITY_MISSING: refusedRow,
  DOMAIN_AC_TOKEN_UNAVAILABLE: refusedRow,
  DOMAIN_AC_UNREACHABLE: refusedRow,
  DOMAIN_AC_REFUSED: refusedRow,
  DOMAIN_AC_SET_HELD: handoffRow,
  DOMAIN_AC_SET_UNRESOLVED: handoffRow,
  DOMAIN_AC_SET_UNAVAILABLE: handoffRow,
  DOMAIN_AC_SET_UNCONFIRMED: {
    ...handoffRow,
    outcome: "failed",
    transactionState: "unknown",
  },
  DOMAIN_AC_PROGRAM_STOP: {
    ...handoffRow,
    outcome: "failed",
    transactionState: "unchanged",
  },
} as const satisfies CauseTable;

export const acCauseTable = {
  ...commonCauses,
  ...acCauses,
} as const satisfies CauseTable;

export function buildAcRead(
  environment: Readonly<Record<string, string | undefined>>,
  parsePath: (value: string) => ParsedPath,
) {
  return command({
    identity: "streamdeck-playground.ac-read",
    route: ["ac", "read"],
    summary: "Read the Air conditioner state from Home Assistant as JSON.",
    input: {
      ...noInput,
      deadlineSupported: true,
    },
    capabilities: { programs: true, diagnostics: true },
    programStopCause: "DOMAIN_AC_PROGRAM_STOP",
    stations: [
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: succeeded,
        trigger: "Home Assistant returned the state of the Air conditioner.",
        repairAction: null,
        guidance: {
          next: {
            kind: "instruction",
            text: "If the mode or target temperature is not the one wanted, run ac set.",
          },
        },
        independentObservable: "streamdeck-playground.ac-read:printed",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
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
        independentObservable: "streamdeck-playground.ac-read:setting-missing",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "DOMAIN_AC_SETTING_INVALID",
        trigger: "The light-dial.json setting file is malformed.",
        repairAction:
          "Fix the invalid field in light-dial.json to match fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Edit light-dial.json so every field is valid, then run ac read again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-read:setting-invalid",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "DOMAIN_AC_ENTITY_MISSING",
        trigger: "No airConditioner entity id is set in light-dial.json.",
        repairAction:
          "Add airConditioner with a climate. entity id to light-dial.json, matching fixtures/light-dial.example.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Add airConditioner to light-dial.json, then run ac read again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-read:entity-missing",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "DOMAIN_AC_TOKEN_UNAVAILABLE",
        trigger: "The 1Password token wrapper failed or returned no token.",
        repairAction:
          "Check tokenWrapper and tokenReference in light-dial.json and sign in to 1Password.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify 1Password token access, then run ac read again.",
          },
        },
        independentObservable:
          "streamdeck-playground.ac-read:token-unavailable",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "DOMAIN_AC_UNREACHABLE",
        trigger: "Home Assistant could not be reached over the network.",
        repairAction:
          "Check that Home Assistant is running and reachable at the URL in light-dial.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Restore Home Assistant connectivity, then run ac read again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-read:unreachable",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "DOMAIN_AC_REFUSED",
        trigger: "Home Assistant refused the request or returned invalid data.",
        repairAction:
          "Check the Home Assistant token and airConditioner entity id in light-dial.json.",
        guidance: {
          next: {
            kind: "instruction",
            text: "Verify Home Assistant permissions and airConditioner entity id, then run ac read again.",
          },
        },
        independentObservable: "streamdeck-playground.ac-read:refused",
      }),
      station(acCauseTable, {
        ...stationWords,
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "DOMAIN_AC_PROGRAM_STOP",
        trigger: "The 1Password token wrapper was stopped by the deadline.",
        repairAction:
          "Check why the token wrapper hung, then run ac read again.",
        guidance: {
          handoff: {
            owner: "human",
            reason: "The token wrapper did not finish before the deadline.",
            inspect: [
              {
                kind: "instruction",
                text: "Verify tokenWrapper in light-dial.json responds promptly, then run ac read again.",
              },
            ],
          },
        },
        independentObservable: "streamdeck-playground.ac-read:program-stop",
      }),
    ],
    run: async (_input, context) => {
      context.diagnostics.record("ac.read.start", {});
      const prepared = await prepareAcCall(
        environment,
        context.programs,
        parsePath,
        context.signal,
      );
      if (!prepared.ok) {
        context.diagnostics.record(
          "ac.read.prepared",
          { ok: false, causeCode: prepared.causeCode },
          "warning",
        );
        return context.result(
          {
            commandIdentity: "streamdeck-playground.ac-read",
            causeCode: prepared.causeCode,
          },
          { message: prepared.message, data: null, effects: noEffects },
        );
      }
      const reading = await readAirConditioner(
        prepared.config,
        prepared.token,
        context.signal,
      );
      if (!reading.ok) {
        const causeCode =
          reading.kind === "unreachable"
            ? "DOMAIN_AC_UNREACHABLE"
            : "DOMAIN_AC_REFUSED";
        context.diagnostics.record(
          "ac.read.result",
          { ok: false, causeCode },
          "warning",
        );
        return context.result(
          { commandIdentity: "streamdeck-playground.ac-read", causeCode },
          {
            message:
              reading.kind === "unreachable"
                ? "Home Assistant could not be reached."
                : "Home Assistant refused the Air conditioner read request.",
            data: null,
            effects: noEffects,
          },
        );
      }
      context.diagnostics.record("ac.read.result", {
        ok: true,
        mode: reading.output.mode,
      });
      const summary =
        reading.output.mode === "off"
          ? "Off."
          : `Cool ${String(reading.output.targetTemperature)}C.`;
      return context.result(
        {
          commandIdentity: "streamdeck-playground.ac-read",
          causeCode: succeeded,
        },
        { message: summary, data: reading.output, effects: noEffects },
      );
    },
  });
}
