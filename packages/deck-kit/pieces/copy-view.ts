import type { NamedView } from "../contract/pieces.ts";
import type { NoView, ViewSlot } from "../contract/recipes.ts";

export const noView: ViewSlot<NoView> = {
  parse: () => ({ kind: "none" }),
  save: () => ({}),
  panel: { kind: "none" },
};

function savedName(saved: unknown, key: string): string | undefined {
  if (typeof saved !== "object" || saved === null || !Object.hasOwn(saved, key))
    return undefined;
  const value: unknown = Reflect.get(saved, key);
  return typeof value === "string" && value !== "" ? value : undefined;
}

export function rememberByName(settingKey: string): ViewSlot<NamedView> {
  return {
    parse: (saved) => {
      const name = savedName(saved, settingKey);
      return name === undefined ? { kind: "first" } : { kind: "named", name };
    },
    save: (view) => (view.kind === "named" ? { [settingKey]: view.name } : {}),
    panel: { kind: "none" },
  };
}
