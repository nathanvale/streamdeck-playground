---
name: deck-design
description: "Design, build, change or review a Stream Deck key, dial or Connector by composing deck-kit pieces, and teach the composition to a person who asks. Use in any project that depends on deck-kit."
---

# Deck Design

- **Situations:** scan [situations.md](situations.md) before you write or review a Recipe: it maps what you want the control to do to the piece that does it.
- **Terms:** read [vocabulary.md](vocabulary.md) when a term is unclear.
- **Contract and example:** `KeyRecipe` and its Slots live in deck-kit's `contract/recipes.ts`, the Connector in `contract/connector.ts`; `plugin/recipes/person-key.ts` with `tests/recipes/person-key.test.ts` is a worked Recipe and table.
- **Connectors:** read [connector.md](connector.md) before you write or change one.
- **Gates:** propose each gate in [gates.md](gates.md) that the project lacks.

## Steer (default)

You were asked to design, build or change a key, a dial or a Connector.

1. **Brief.** Before your first edit, write these four lines, and repeat them in your final reply:
   - **Thing:** the outside thing and its Connector, existing or new.
   - **Recipe:** Key recipe, and what each Slot does in the owner's words. The Deck core refuses a Dial recipe until the Dial engine lands.
   - **Pieces:** the situations row for each Slot, or "inline" with the reason.
   - **Proof:** the table test rows (plain calls of each Slot; the `deck-kit/testing` fakes are for the Plug and Connector), the MCP Deck press, and the hardware run.
2. **Write** the Recipe, applying every decision under Decide.
3. **Check** it against every line of [review-checklist.md](review-checklist.md).

Steer is done when you have checked every line of the Done list.

## Review

You were asked to review a Recipe, a Piece or a Connector.

Change nothing. Open [review-checklist.md](review-checklist.md) and walk every line of it, one at a time. Report each finding with its file, line, the checklist line it hits and the smallest fix. Then give one verdict: **sound**, **fix-first** or **rethink**.

Review is done when your reply names every line of [review-checklist.md](review-checklist.md) as a finding or as clean.

## Teach

A person asks how a control works or how to build one.

1. **Show** the recipe: the Recipe's object literal, one Slot per line.
2. **Name** each Slot's situations row and what the Deck core does with its Intent.
3. **Answer** their questions, taking any term from [vocabulary.md](vocabulary.md). Teach is done when they decide; then return to Steer.

## Decide

- **Put files where the project's recipes zone says.** The fallow `recipes` boundary zone names the Recipe folder; its table test goes in the matching tests folder. In streamdeck-playground that is `plugin/recipes/<name>.ts` and `tests/recipes/<name>.test.ts`; copy the layout of the nearest existing Recipe.
- **Import only names `deck-kit`'s `index.ts` defines itself** (`export type X = ...` or `export const x = ...`). A Recipe may import only the public zone. A name `index.ts` passes through with `export ... from`, including `export type *` and the brands list (such as `NoView`, `ControlId` or `Milliseconds`), resolves to `contract/` and fails the boundary check. When you need one, add an alias line to `index.ts` (`export type NoView = recipes.NoView;`) in the same change.
- **Fill every Slot from a piece.** Take the piece from [situations.md](situations.md); an unused gesture Slot returns `{ kind: "none" }` inline until `ignore` lands in `pieces/` (ticket 2). Keep a missing behaviour inline in the Recipe until a second Recipe needs it, then move it into deck-kit's `pieces/` with its situations row in the same change.
- **Return Intents; do no input or output.** A Recipe or Piece never imports `@elgato/streamdeck`, a runner, a clock or a Connector. Import types and helpers from `deck-kit`, and test fakes (`fakeConnector`, `fakeSurface`, `fakeClock`) from `deck-kit/testing`. Reading, sending, drawing and timing belong to the Deck core.
- **Write one flat recipe.** A Recipe is one object literal ending `as const satisfies KeyRecipe<Shared, View>` or `DialRecipe<Shared, View>`. Compose pieces one level deep.
- **Keep pieces plain.** Named types, at most the `Shared`, `View` and `Card` type parameters, a declared return type, no conditional or mapped types.
- **Share state by Connector, remember by Copy view.** What every copy sees lives in the Connector's Shared state; what one copy remembers lives in its Copy view.
- **Send whole targets.** A send carries the whole desired state, never a step, so Clicks during a send are never lost.
- **Prove with a table.** One row per Slot: state, view and gesture in; Intent and card out.
- **Keep helpers beside their concept.** A helper stays unexported in the file of the piece it serves. Used by a second file, it moves to a file named for that concept. Never create `utils`, `helpers`, `common`, `shared` or `misc`.
- **Leave wiring to the Plug.** A Recipe names neither its action id nor its Connector, so one recipe serves many copies and Connectors.
- **Use the glossary's words:** Key press, Key hold, Turn, Pressed turn, Dial press, Strip tap, Long touch, Key card, Strip card, Stale card, Offline card.

## Done

- The Recipe names neither its action id nor its Connector; the Plug line does.
- Every Slot is filled by a situations row or named inline with its reason.
- The project's typecheck, lint and fallow pass with no new `as`, suppression or cast.
- The table test passes, and one of its rows was seen red.
- The Plug line and the manifest entry are in; for a key, an MCP Deck press is recorded (place it, press it with the StreamDeck MCP, read the plugin log); the hardware run is recorded, or you say why it did not run.
