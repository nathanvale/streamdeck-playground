import { plug } from "deck-kit";
import type { Plug } from "deck-kit";
import { acConnector } from "./connectors/ac.ts";
import type { AcStateLog } from "./connectors/ac.ts";
import type { CliRun } from "./connectors/cli-run.ts";
import { lightConnector } from "./connectors/light.ts";
import type { LightStateLog } from "./connectors/light.ts";
import { personKeyConnector } from "./connectors/people.ts";
import { acDial, acDialId } from "./recipes/ac-dial.ts";
import { lightDial, lightDialId } from "./recipes/light-dial.ts";
import { lightKey, lightKeyId } from "./recipes/light-key.ts";
import { peopleDial, peopleDialId } from "./recipes/people-dial.ts";
import { personKey, personKeyId } from "./recipes/person-key.ts";

export function wikiDeckPlugs(
  run: CliRun,
  logLight?: (entry: LightStateLog) => void,
  logAc?: (entry: AcStateLog) => void,
): ReadonlyArray<Plug> {
  const people = personKeyConnector(run);
  const lights = lightConnector(run, logLight);
  const ac = acConnector(run, logAc);
  return [
    plug(personKeyId, people, personKey),
    plug(peopleDialId, people, peopleDial),
    plug(lightDialId, lights, lightDial),
    plug(lightKeyId, lights, lightKey),
    plug(acDialId, ac, acDial),
  ];
}
