import type { CauseTable, ParsedPath } from "agent-cli-kernel";
import { command, commonCauses, contractFor, station } from "agent-cli-kernel";
import { diagnosticsAddon } from "agent-cli-kernel/addons/diagnostics";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { join } from "node:path";
import { decodeStrict } from "../scripts/strict-text.ts";
import { acCauses, buildAcRead } from "./ac-read.ts";
import { buildAcSet } from "./ac-set.ts";
import {
  noEffects,
  noInput,
  refusedRow,
  stationWords,
  succeeded,
} from "./command-defaults.ts";
import { buildLightRead, lightCauses } from "./light-commands.ts";
import { buildLightSet, lightSetState } from "./light-set-command.ts";
import { readRoster } from "./people-roster.ts";

const causes = {
  ...commonCauses,
  DOMAIN_PEOPLE_ROSTER_FILE_MISSING: refusedRow,
  DOMAIN_PEOPLE_ROSTER_MALFORMED: refusedRow,
  ...lightCauses,
  ...acCauses,
} as const satisfies CauseTable;

const committedRosterFile = join(
  import.meta.dirname,
  "..",
  "fixtures",
  "people-roster.json",
);

const status = command({
  identity: "streamdeck-playground.status",
  route: ["status"],
  summary: "Report that this command-line tool runs.",
  input: noInput,
  capabilities: {},
  run: (_input, context) =>
    context.result(
      {
        commandIdentity: "streamdeck-playground.status",
        causeCode: succeeded,
      },
      {
        message: "The command-line tool runs.",
        data: { ready: true },
        effects: noEffects,
      },
    ),
});

const people = command({
  identity: "streamdeck-playground.people",
  route: ["people"],
  summary:
    "Print the People roster as Feed JSON, soonest Next time first, then people with no Next time by first name.",
  input: {
    ...noInput,
    deadlineSupported: true,
    options: [
      {
        name: "--roster-file",
        aliases: [],
        summary:
          "A roster JSON file to read instead of the committed made-up roster.",
        required: false,
        repeatable: false,
        value: {
          kind: "string",
          minLength: 1,
          maxLength: 4096,
          choices: null,
          pattern: null,
        },
      },
    ],
  },
  capabilities: { diagnostics: true },
  stations: [
    station(causes, {
      ...stationWords,
      commandIdentity: "streamdeck-playground.people",
      causeCode: succeeded,
      trigger: "The roster file was read and every entry is well formed.",
      repairAction: null,
      guidance: { next: { kind: "done" } },
      independentObservable: "streamdeck-playground.people:printed",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: "streamdeck-playground.people",
      causeCode: "DOMAIN_PEOPLE_ROSTER_FILE_MISSING",
      trigger: "No file exists at the roster path.",
      repairAction:
        "Give --roster-file a path that exists, or leave it out to read the committed roster.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Run people again without --roster-file.",
        },
      },
      independentObservable: "streamdeck-playground.people:file-missing",
    }),
    station(causes, {
      ...stationWords,
      commandIdentity: "streamdeck-playground.people",
      causeCode: "DOMAIN_PEOPLE_ROSTER_MALFORMED",
      trigger:
        "The roster file is not JSON or holds an entry that is not well formed.",
      repairAction: "Fix the entry the message names, then run people again.",
      guidance: {
        next: {
          kind: "instruction",
          text: "Edit the roster file so each entry has a firstName and a noteLink.",
        },
      },
      independentObservable: "streamdeck-playground.people:malformed",
    }),
  ],
  run: async (input, context) => {
    const path = input["--roster-file"] ?? committedRosterFile;
    context.diagnostics.record("people.start", {
      source: input["--roster-file"] === undefined ? "committed" : "given",
    });
    const file = Bun.file(path);
    if (!(await file.exists())) {
      context.diagnostics.record("people.roster", { found: false }, "warning");
      return context.result(
        {
          commandIdentity: "streamdeck-playground.people",
          causeCode: "DOMAIN_PEOPLE_ROSTER_FILE_MISSING",
        },
        {
          message: "No roster file exists at the given path.",
          data: null,
          effects: noEffects,
        },
      );
    }
    const decoded = decodeStrict(await file.bytes());
    if (decoded.kind === "not-utf8") {
      context.diagnostics.record(
        "people.roster",
        { found: true, wellFormed: false },
        "warning",
      );
      return context.result(
        {
          commandIdentity: "streamdeck-playground.people",
          causeCode: "DOMAIN_PEOPLE_ROSTER_MALFORMED",
        },
        {
          message: "The roster file is not valid UTF-8 text.",
          data: null,
          effects: noEffects,
        },
      );
    }
    const reading = readRoster(decoded.text);
    if (reading.kind === "malformed") {
      context.diagnostics.record(
        "people.roster",
        { found: true, wellFormed: false },
        "warning",
      );
      return context.result(
        {
          commandIdentity: "streamdeck-playground.people",
          causeCode: "DOMAIN_PEOPLE_ROSTER_MALFORMED",
        },
        { message: reading.reason, data: null, effects: noEffects },
      );
    }
    context.diagnostics.record("people.roster", {
      found: true,
      wellFormed: true,
      count: reading.feed.people.length,
    });
    return context.result(
      {
        commandIdentity: "streamdeck-playground.people",
        causeCode: succeeded,
      },
      {
        message: `${String(reading.feed.people.length)} people.`,
        data: reading.feed,
        effects: noEffects,
      },
    );
  },
});

function buildCommands(
  environment: Readonly<Record<string, string | undefined>>,
  parsePath: (value: string) => ParsedPath,
  lightState: ReturnType<typeof lightSetState>,
) {
  return [
    status,
    people,
    buildLightRead(environment, parsePath),
    buildLightSet(environment, parsePath, lightState),
    buildAcRead(environment, parsePath),
    buildAcSet(environment, parsePath, lightState),
  ] as const;
}

const cli = "streamdeck-playground";

export function streamdeckCli(
  environment: Readonly<Record<string, string | undefined>>,
  argv: readonly string[],
) {
  const boundary: { parsePath?: (value: string) => ParsedPath } = {};
  const parseExecutable = (value: string): ParsedPath => {
    if (boundary.parsePath === undefined) {
      throw new Error("contract-not-initialized");
    }
    return boundary.parsePath(value);
  };
  const lightState = lightSetState(environment);
  const contract = contractFor({
    cli,
    commands: buildCommands(environment, parseExecutable, lightState),
    causes,
    state: lightState.addon.descriptor,
    installedAddons: ["state", "programs", "diagnostics"],
  });
  boundary.parsePath = contract.boundary.path;
  return {
    contract,
    setup: {
      addons: {
        programs: programsAddon(),
        diagnostics: diagnosticsAddon({ cli, environment, argv }),
      },
      emergencyRecord: lightState.addon.emergencyRecord,
    },
  };
}
