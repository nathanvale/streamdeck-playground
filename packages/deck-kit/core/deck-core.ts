import type { ActionId, ConnectorId, ControlId } from "../contract/brands.ts";
import type {
  deckCore as deckCoreSignature,
  DeckEvent,
  Plug,
} from "../contract/deck-core.ts";
import { sharedLane } from "./lane.ts";
import type { LaneBase } from "./lane.ts";
import type { MountedCopy, MountEnv, PlugBinding } from "./mount.ts";
import { bindingOf } from "./plug.ts";
import { dialRefusal, watchRefusal } from "./refusals.ts";

function wire(plugs: ReadonlyArray<Plug>): Map<ControlId, PlugBinding> {
  const byControl = new Map<ControlId, PlugBinding>();
  const byConnector = new Map<ConnectorId, PlugBinding>();
  for (const made of plugs) {
    const binding = bindingOf(made);
    if (binding === undefined)
      throw new Error(`Plug ${made.id} was not made by plug().`);
    if (byControl.has(binding.id))
      throw new Error(`Plug id ${binding.id} appears twice.`);
    const sibling = byConnector.get(binding.connectorId);
    if (sibling !== undefined && sibling.connector !== binding.connector)
      throw new Error(
        `Connector id ${binding.connectorId} is held by two different Connector objects.`,
      );
    if (binding.readKind === "watch") throw new Error(watchRefusal);
    if (binding.recipeKind === "dial") throw new Error(dialRefusal);
    byControl.set(binding.id, binding);
    byConnector.set(binding.connectorId, binding);
  }
  return byControl;
}

export const deckCore: typeof deckCoreSignature = (ports, timing, plugs) => {
  const bindings = wire(plugs);
  const lanes = new Map<ConnectorId, LaneBase>();
  const copies = new Map<ActionId, MountedCopy>();
  const ignoredEvents = new Set<DeckEvent["kind"]>();
  let stopped = false;
  const env: MountEnv = {
    ports,
    timing,
    laneFor: (connector) => sharedLane(lanes, connector, ports, timing),
  };

  return {
    appear: async (copy) => {
      if (stopped) return { kind: "placed" };
      const binding = bindings.get(copy.control);
      if (binding === undefined) {
        ports.log({ kind: "unknownControl", control: copy.control });
        return { kind: "unknownControl", control: copy.control };
      }
      const previous = copies.get(copy.id);
      const mounted = binding.mount(env, copy);
      copies.set(copy.id, mounted);
      const starting = mounted.start();
      previous?.dispose();
      await starting;
      return { kind: "placed" };
    },
    disappear: (copy) => {
      copies.get(copy)?.dispose();
      copies.delete(copy);
    },
    input: async (copy, input) => {
      if (stopped) return;
      await copies.get(copy)?.input(input);
    },
    event: (event) => {
      if (stopped || ignoredEvents.has(event.kind)) return;
      ignoredEvents.add(event.kind);
      ports.log({ kind: "eventIgnored", event: event.kind });
    },
    stop: () => {
      stopped = true;
      for (const copy of copies.values()) copy.dispose();
      copies.clear();
      for (const lane of lanes.values()) lane.halt();
    },
  };
};
