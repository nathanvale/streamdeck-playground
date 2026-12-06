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
  DeckLog,
  DialRecipe,
  Gesture,
  KeyRecipe,
  Milliseconds,
  NoView,
} from "deck-kit";
import { acConnector } from "../../plugin/connectors/ac.ts";
import type { CliRun } from "../../plugin/connectors/cli-run.ts";
import { lightConnector } from "../../plugin/connectors/light.ts";
import { personKeyConnector } from "../../plugin/connectors/people.ts";
import { acDial, acDialId } from "../../plugin/recipes/ac-dial.ts";
import { lightDial, lightDialId } from "../../plugin/recipes/light-dial.ts";
import type { LightState } from "../../plugin/recipes/light-dial.ts";
import { lightKey, lightKeyId } from "../../plugin/recipes/light-key.ts";
import type { LightKeyState } from "../../plugin/recipes/light-key.ts";
import { peopleDial, peopleDialId } from "../../plugin/recipes/people-dial.ts";
import { personKey, personKeyId } from "../../plugin/recipes/person-key.ts";
import type {
  PersonKeyState,
  PersonView,
} from "../../plugin/recipes/person-key.ts";

type PersonRecipe = KeyRecipe<PersonKeyState, PersonView>;
type LightDialRecipe = DialRecipe<LightState, NoView>;
type LightKeyRecipe = KeyRecipe<LightKeyState, NoView>;

declare const someClicks: Clicks;
declare const run: CliRun;
declare const switchOff: Gesture<LightState, NoView>;
declare const holdless: Omit<PersonRecipe, "hold">;
declare const lightKeyHoldless: Omit<LightKeyRecipe, "hold">;
declare const hintless: Omit<LightDialRecipe, "hints">;
declare const took: Milliseconds;
declare const trace: CallTrace;

const code = valueOrThrow(causeCode("SUCCESS_UNCHANGED"));
const key = valueOrThrow(diagnosticsKey("run-0001.jsonl"));
const connector = valueOrThrow(connectorId("lights"));
const why = "noFile";
const people = personKeyConnector(run);
const lights = lightConnector(run);
const ac = acConnector(run);

export const keyPlug = plug(personKeyId, people, personKey);
export const peopleDialPlug = plug(peopleDialId, people, peopleDial);
export const lightDialPlug = plug(lightDialId, lights, lightDial);
export const lightKeyPlug = plug(lightKeyId, lights, lightKey);
export const acDialPlug = plug(acDialId, ac, acDial);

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

// @ts-expect-error: a Light key recipe must fill every slot, hold included
export const missingLightKeySlot: LightKeyRecipe = lightKeyHoldless;

// @ts-expect-error: a Dial recipe must fill every slot, hints included
export const missingDialSlot: LightDialRecipe = hintless;

// @ts-expect-error: a People recipe cannot plug into the Light connector
export const wrongPlug = plug(personKeyId, lights, personKey);

// @ts-expect-error: a Light dial recipe cannot plug into the People connector
export const wrongDialPlug = plug(lightDialId, people, lightDial);

// @ts-expect-error: a Light key recipe cannot plug into the People connector
export const wrongLightKeyPlug = plug(lightKeyId, people, lightKey);

// @ts-expect-error: an AC dial recipe cannot plug into the Light connector
export const wrongAcDialPlug = plug(acDialId, lights, acDial);

// @ts-expect-error: a recorded trace must carry its diagnostics key
export const noKey: CallTrace = { kind: "recorded", causeCode: code };

// @ts-expect-error: a diagnostics key is not a cause code
export const swapped: CallTrace = { kind: "unrecorded", causeCode: key, why };

// @ts-expect-error: an unrecorded trace says why it has no record
export const noWhy: CallTrace = { kind: "unrecorded", causeCode: code };

// @ts-expect-error: a landed read carries no trace
export const landed: DeckLog = { kind: "readLanded", connector, took, trace };
