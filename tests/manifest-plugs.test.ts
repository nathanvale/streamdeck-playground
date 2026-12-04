import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { wikiDeckControls } from "../plugin/plugs.ts";

const dialsOnTheOldEngine = new Set([
  "com.example.wikideck.people",
  "com.example.wikideck.light",
]);
const controllerOf = { key: "Keypad", dial: "Encoder" } as const;

type ManifestAction = {
  readonly uuid: string;
  readonly controllers: ReadonlyArray<unknown>;
};

function manifestActions(): ReadonlyArray<ManifestAction> {
  const manifest: unknown = JSON.parse(
    readFileSync(
      join(
        import.meta.dir,
        "..",
        "plugin",
        "com.example.wikideck.sdPlugin",
        "manifest.json",
      ),
      "utf8",
    ),
  );
  const actions: unknown = Reflect.get(Object(manifest), "Actions");
  if (!Array.isArray(actions)) throw new Error("The manifest has no Actions.");
  return actions.map((action: unknown) => {
    const uuid: unknown = Reflect.get(Object(action), "UUID");
    const controllers: unknown = Reflect.get(Object(action), "Controllers");
    if (typeof uuid !== "string" || !Array.isArray(controllers))
      throw new Error("A manifest action has no UUID or Controllers.");
    return { uuid, controllers };
  });
}

test("every manifest action has a Plug of the same kind", () => {
  const unplugged: Array<string> = [];

  for (const action of manifestActions()) {
    const control = wikiDeckControls.find((found) => found.id === action.uuid);
    if (control === undefined) {
      if (!dialsOnTheOldEngine.has(action.uuid)) unplugged.push(action.uuid);
      continue;
    }
    expect(action.controllers).toEqual([controllerOf[control.kind]]);
  }

  expect(unplugged).toEqual([]);
});

test("every Plug has a manifest action", () => {
  const uuids = new Set(manifestActions().map((action) => action.uuid));

  for (const control of wikiDeckControls)
    expect(uuids.has(control.id)).toBe(true);
});
