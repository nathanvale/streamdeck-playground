import {
  causeCode,
  connectorId,
  diagnosticsKey,
  plug,
  valueOrThrow,
} from "deck-kit";
import type {
  CallTrace,
  Clicks,
  Connector,
  DeckLog,
  Gesture,
  KeyRecipe,
  Milliseconds,
  NoView,
} from "deck-kit";
import { personKeyConnector } from "../../plugin/connectors/people.ts";
import type { CliRun } from "../../plugin/connectors/cli-run.ts";
import { personKey, personKeyId } from "../../plugin/recipes/person-key.ts";
import type {
  PersonKeyState,
  PersonView,
} from "../../plugin/recipes/person-key.ts";

type LightState = { readonly on: boolean };
type PersonRecipe = KeyRecipe<PersonKeyState, PersonView>;

declare const someClicks: Clicks;
declare const run: CliRun;
declare const lightConnector: Connector<LightState>;
declare const switchOff: Gesture<LightState, NoView>;
declare const holdless: Omit<PersonRecipe, "hold">;
declare const took: Milliseconds;
declare const trace: CallTrace;

const code = valueOrThrow(causeCode("SUCCESS_UNCHANGED"));
const key = valueOrThrow(diagnosticsKey("run-0001.jsonl"));
const connector = valueOrThrow(connectorId("lights"));
const why = "noFile";

export const keyPlug = plug(personKeyId, personKeyConnector(run), personKey);

export const recorded: CallTrace = {
  kind: "recorded",
  causeCode: code,
  diagnostics: key,
};

// @ts-expect-error: a Light piece cannot fill a People slot
export const wrongSlot: PersonRecipe = { ...personKey, press: switchOff };

// @ts-expect-error: Clicks are not Milliseconds
export const swappedUnit: Milliseconds = someClicks;

// @ts-expect-error: a Key recipe must fill every slot, hold included
export const missingSlot: PersonRecipe = holdless;

// @ts-expect-error: a People recipe cannot plug into the Light connector
export const wrongPlug = plug(personKeyId, lightConnector, personKey);

// @ts-expect-error: a recorded trace must carry its diagnostics key
export const noKey: CallTrace = { kind: "recorded", causeCode: code };

// @ts-expect-error: a diagnostics key is not a cause code
export const swapped: CallTrace = { kind: "unrecorded", causeCode: key, why };

// @ts-expect-error: an unrecorded trace says why it has no record
export const noWhy: CallTrace = { kind: "unrecorded", causeCode: code };

// @ts-expect-error: a landed read carries no trace
export const landed: DeckLog = { kind: "readLanded", connector, took, trace };
