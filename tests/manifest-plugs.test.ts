import { expect, test } from "bun:test";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { controlId, plugKind, valueOrThrow } from "deck-kit";
import type { ControlId } from "deck-kit";
import type { CliRun } from "../plugin/connectors/cli-run.ts";
import { wikiDeckPlugs } from "../plugin/plugs.ts";

const controllerOf = { key: "Keypad", dial: "Encoder" } as const;

const noSpawnRun: CliRun = () =>
  Promise.reject(new Error("wikiDeckPlugs must not spawn a CLI process."));

type ManifestAction = {
  readonly uuid: ControlId;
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
    return { uuid: valueOrThrow(controlId(uuid)), controllers };
  });
}

test("every manifest action has a Plug of the same kind", () => {
  const actions = manifestActions();
  expect(actions.length).toBeGreaterThan(0);
  const plugs = wikiDeckPlugs(noSpawnRun);

  for (const action of actions) {
    const matching = plugs.filter((found) => found.id === action.uuid);
    expect(matching.map((found) => found.id)).toEqual([action.uuid]);
    const [matched] = matching;
    if (matched !== undefined)
      expect(action.controllers).toEqual([controllerOf[plugKind(matched)]]);
  }
});

test("every Plug has a manifest action", () => {
  const uuids = new Set(manifestActions().map((action) => action.uuid));
  const plugs = wikiDeckPlugs(noSpawnRun);
  expect(plugs.length).toBeGreaterThan(0);

  for (const item of plugs) expect(uuids.has(item.id)).toBe(true);
});
