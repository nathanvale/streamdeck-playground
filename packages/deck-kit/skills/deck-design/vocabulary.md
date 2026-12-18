# Vocabulary

[GLOSSARY.md](../../GLOSSARY.md) owns these words; this list is a reminder of the ones this skill uses.

- **Deck core:** reads and sends for each Connector, keeps Shared state and Copy views, turns gestures into Intents, draws cards.
- **Connector:** one outside thing: how it is read and whether it can be sent a change.
- **Recipe:** a recipe of Slots for one kind of placed action: a Key recipe or a Dial recipe.
- **Slot:** one named place in a Recipe a Piece fills.
- **Piece:** a small shared piece that fills a Slot in two or more Recipes.
- **Intent:** what a Slot tells the Deck core to do.
- **Shared state** and **Copy view:** what every copy sees, and what one copy remembers.
- **Plug:** a checked pairing of an action id, one Connector and one Recipe.
- **Stale card** and **Offline card:** a card still showing the last good values after two failed reads (marked offline), or a card with no values when no read has ever succeeded (`failing` reading).
