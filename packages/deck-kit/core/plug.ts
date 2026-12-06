import { plugOf } from "../contract/brands.ts";
import type { Plug, plug as plugSignature } from "../contract/deck-core.ts";
import type { Recipe } from "../contract/recipes.ts";
import { DialCopy } from "./dial-copy.ts";
import { KeyCopy } from "./key-copy.ts";
import type { PlugBinding } from "./mount.ts";

const bindings = new WeakMap<Plug, PlugBinding>();

export const plug: typeof plugSignature = (id, connector, recipe) => {
  const made = plugOf(id);
  bindings.set(made, {
    id,
    connectorId: connector.id,
    connector,
    readKind: connector.read.kind,
    recipeKind: recipe.kind,
    mount: (env, copy) =>
      recipe.kind === "dial"
        ? new DialCopy(env, connector, recipe, copy)
        : new KeyCopy(env, connector, recipe, copy),
  });
  return made;
};

export function bindingOf(made: Plug): PlugBinding | undefined {
  return bindings.get(made);
}

export function plugKind(made: Plug): Recipe<unknown, unknown>["kind"] {
  const binding = bindings.get(made);
  if (binding === undefined)
    throw new Error(`Plug ${made.id} was not made by plug().`);
  return binding.recipeKind;
}
