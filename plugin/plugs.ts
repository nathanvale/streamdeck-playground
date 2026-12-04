import { plug } from "deck-kit";
import type { ControlId, Plug } from "deck-kit";
import type { CliRun } from "./connectors/cli-run.ts";
import { personKeyConnector } from "./connectors/people.ts";
import { personKey, personKeyId } from "./recipes/person-key.ts";

export type WikiDeckControl = {
  readonly id: ControlId;
  readonly kind: "key" | "dial";
  readonly plug: (run: CliRun) => Plug;
};

export const wikiDeckControls: ReadonlyArray<WikiDeckControl> = [
  {
    id: personKeyId,
    kind: personKey.kind,
    plug: (run) => plug(personKeyId, personKeyConnector(run), personKey),
  },
];
