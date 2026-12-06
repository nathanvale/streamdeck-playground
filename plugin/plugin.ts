import { streamDeck } from "@elgato/streamdeck";
import { deckCore, milliseconds, sdkAdapter, valueOrThrow } from "deck-kit";
import { bunCliRun } from "./connectors/cli-run.ts";
import { openNote } from "./connectors/note-link.ts";
import { wikiDeckPlugs } from "./plugs.ts";

const bunPath = process.env.WIKI_DECK_BUN;
const cliPath = process.env.WIKI_DECK_CLI;
if (!bunPath || !cliPath) throw new Error("feed-build-config");

const adapter = sdkAdapter((link) => openNote(link));
const deckLogger = streamDeck.logger.createScope("deck");
const run = bunCliRun(bunPath, cliPath);
const plugs = wikiDeckPlugs(
  run,
  (entry) => {
    deckLogger.info(JSON.stringify(entry));
  },
  (entry) => {
    deckLogger.info(JSON.stringify(entry));
  },
);
adapter.connect(
  deckCore(
    adapter.ports,
    {
      holdAfter: valueOrThrow(milliseconds(500)),
      staleAfterFailures: 2,
    },
    plugs,
  ),
  plugs.map((item) => item.id),
);
await streamDeck.connect();
