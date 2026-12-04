import type { ConnectorId, ControlId } from "../contract/brands.ts";
import type { Connector } from "../contract/connector.ts";
import type {
  DeckCopy,
  DeckCorePorts,
  DeckInput,
  DeckTiming,
} from "../contract/deck-core.ts";
import type { Lane } from "./lane.ts";

export type MountEnv = {
  readonly ports: DeckCorePorts;
  readonly timing: DeckTiming;
  readonly laneFor: <Shared>(connector: Connector<Shared>) => Lane<Shared>;
};

export type MountedCopy = {
  readonly start: () => Promise<void>;
  readonly input: (input: DeckInput) => Promise<void>;
  readonly dispose: () => void;
};

export type PlugBinding = {
  readonly id: ControlId;
  readonly connectorId: ConnectorId;
  readonly connector: object;
  readonly readKind: "poll" | "watch";
  readonly recipeKind: "key" | "dial";
  readonly mount: (env: MountEnv, copy: DeckCopy) => MountedCopy;
};
