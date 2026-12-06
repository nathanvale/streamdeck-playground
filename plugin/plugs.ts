import { plug } from "deck-kit";
import type { ControlId, Plug } from "deck-kit";
import type { CliRun } from "./connectors/cli-run.ts";
import { lightConnector } from "./connectors/light.ts";
import type { LightStateLog } from "./connectors/light.ts";
import { personKeyConnector } from "./connectors/people.ts";
import { lightDial, lightDialId } from "./recipes/light-dial.ts";
import { peopleDial, peopleDialId } from "./recipes/people-dial.ts";
import { personKey, personKeyId } from "./recipes/person-key.ts";

type WikiDeckControl = {
  readonly id: ControlId;
  readonly kind: "key" | "dial";
};

export const wikiDeckControls: ReadonlyArray<WikiDeckControl> = [
  { id: personKeyId, kind: personKey.kind },
  { id: peopleDialId, kind: peopleDial.kind },
  { id: lightDialId, kind: lightDial.kind },
];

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
