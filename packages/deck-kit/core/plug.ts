import { plugOf } from "../contract/brands.ts";
import type { Plug, plug as plugSignature } from "../contract/deck-core.ts";
import { KeyCopy } from "./key-copy.ts";
import type { PlugBinding } from "./mount.ts";
import { dialRefusal } from "./refusals.ts";

const bindings = new WeakMap<Plug, PlugBinding>();

export const plug: typeof plugSignature = (id, connector, recipe) => {
  const made = plugOf(id);
  bindings.set(made, {
    id,
    connectorId: connector.id,
    connector,
    readKind: connector.read.kind,
    recipeKind: recipe.kind,
    mount: (env, copy) => {
      if (recipe.kind === "dial") throw new Error(dialRefusal);
      return new KeyCopy(env, connector, recipe, copy);
    },
  });
  return made;
};

export function bindingOf(made: Plug): PlugBinding | undefined {
  return bindings.get(made);
}
