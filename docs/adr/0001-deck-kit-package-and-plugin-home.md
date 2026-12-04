# deck-kit is a package and a plugin home inside streamdeck-playground

Status: accepted, 4 December 2026 (owner, 1:12 pm: "yes to all four").

## Context

Wiki Deck needed keys as well as dials, and a way to build any Stream Deck control by composing small pieces. The owner wanted that library "easy to port to a package straight away", an agent skill that composes from it, and the library, not the whole repository, to be the agent plugin (owner, 1:04 pm: "Yes, 100% deck kit the plugin not the whole repo").

## Decision

`packages/deck-kit/` is a Bun workspace package from its first commit, with `index.ts` as its only import path, its own glossary, its `testing/` fakes and the deck-design skill. It also carries the two plugin manifests of the nathanvale/skills pattern, so it is the plugin home. Wiki Deck under `plugin/` imports it only as `"deck-kit"`. Import walls held by fallow keep the library free of Wiki Deck code and of the Stream Deck SDK outside its one adapter file.

## Alternatives

- Keep the engines inside `plugin/` and extract later: cheaper today, but every import and test moves at extraction, and agents learn a layout that will change.
- A separate repository now: clean, but every change to the library and its first user would span two repositories and two review loops while the design is still moving.
- The whole repository as the plugin: would ship the owner's private Wiki Deck controls with the skill.

## Consequences

- Publishing deck-kit, or moving it to its own repository, is a copy of one folder.
- The skill owner map (agent-engineering ADR 0003, wiki-personal `skills.md`) needs a row for this plugin home before it is installed.
- The library's words live in its own glossary; Wiki Deck's glossary links to it.
