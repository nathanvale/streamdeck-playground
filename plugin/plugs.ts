import { plug } from "deck-kit";
import type { Plug } from "deck-kit";
import type { CliRun } from "./connectors/cli-run.ts";
import { lightConnector } from "./connectors/light.ts";
import type { LightStateLog } from "./connectors/light.ts";
import { personKeyConnector } from "./connectors/people.ts";
import { lightDial, lightDialId } from "./recipes/light-dial.ts";
import { peopleDial, peopleDialId } from "./recipes/people-dial.ts";
import { personKey, personKeyId } from "./recipes/person-key.ts";

export function wikiDeckPlugs(
  run: CliRun,
  logLight?: (entry: LightStateLog) => void,
): ReadonlyArray<Plug> {
  const people = personKeyConnector(run);
  const lights = lightConnector(run, logLight);
  return [
    plug(personKeyId, people, personKey),
    plug(peopleDialId, people, peopleDial),
    plug(lightDialId, lights, lightDial),
  ];
}
