# Review checklist

Each line is the review form of one decision under Decide in [SKILL.md](SKILL.md), in the same order. Name every line a finding or clean.

- a Recipe or its table test outside the folders the project's recipes zone names;
- an import of a `deck-kit` name that `index.ts` passes through with `export ... from` instead of defining it;
- a Slot holding code a situations row already covers, or an inline behaviour now used by a second Recipe;
- an import of `@elgato/streamdeck`, a runner, a clock or a Connector in a Recipe or Piece;
- a Recipe that is not one object literal checked with `as const satisfies`, or pieces nested more than one level;
- a Piece with a conditional or mapped type, more than the `Shared`, `View` and `Card` type parameters, or no declared return type;
- per-copy memory kept in Shared state, or shared truth kept in a Copy view;
- a send carrying a step instead of a whole target;
- a Slot with no table row, or a table test never seen red;
- a function exported from the file it serves while only one file uses it, or a file or folder named `utils`, `helpers`, `common`, `shared` or `misc`;
- a Recipe that names its action id or Connector instead of leaving both to its Plug;
- a gesture, card or state named outside the glossary.
