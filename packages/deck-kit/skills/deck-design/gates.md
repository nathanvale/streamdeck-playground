# Gates

A gate holds a decision better than review does. Propose each one the project lacks.

- `tsc` with `strict`, `exactOptionalPropertyTypes`, `noUncheckedIndexedAccess` and `erasableSyntaxOnly`: a missing Slot or a Piece on the wrong Connector fails to compile.
- typescript-eslint: `switch-exhaustiveness-check`, `explicit-module-boundary-types`, `consistent-type-assertions` with `assertionStyle: "never"`, `no-unnecessary-type-parameters`.
- fallow, for every import wall (never an import lint rule): `boundaries` zones keep recipes on deck-kit's `index.ts` and core and pieces on the contract; a `rulePacks` import rule refuses `@elgato/streamdeck` outside `stream-deck/` and deep paths into deck-kit, with `policy-violation` set to `error`.
- Order for a new gate: compiler, then fallow (imports, calls, zones, cycles, unused code), then lint only for a code shape inside one file, then tests.
- deck-kit's catalogue test (arriving in ticket 2): every export of `pieces/` has a row in [situations.md](situations.md), and no file or folder is named `utils`, `helpers`, `common`, `shared` or `misc`.
