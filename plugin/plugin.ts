import { streamDeck } from "@elgato/streamdeck";
import { deckCore, milliseconds, sdkAdapter, valueOrThrow } from "deck-kit";
import { bunCliRun } from "./connectors/cli-run.ts";
import { DialEngine } from "./dial-engine.ts";
import { PeopleAction } from "./people-action.ts";
import { peopleConnector } from "./people-connector.ts";
import { openNote, peopleFeedRunner } from "./people-runtime.ts";
import { wikiDeckControls } from "./plugs.ts";

const bunPath = process.env.WIKI_DECK_BUN;
const cliPath = process.env.WIKI_DECK_CLI;
if (!bunPath || !cliPath) throw new Error("feed-build-config");
const logger = streamDeck.logger.createScope("people");
const log = (event: object) => {
  logger.info(JSON.stringify(event));
};
const dial = new DialEngine(
  {
    log,
    schedule: (callback, milliseconds) => {
      const timer = setTimeout(() => {
        void callback();
      }, milliseconds);
      return () => {
        clearTimeout(timer);
      };
    },
  },
  peopleConnector({
    feed: peopleFeedRunner(bunPath, cliPath),
    open: openNote,
    log,
  }),
);
streamDeck.actions.registerAction(new PeopleAction(dial));
const adapter = sdkAdapter(async (link) => {
  try {
    await openNote(link);
    return { kind: "opened" };
  } catch {
    return { kind: "failed" };
  }
});
const run = bunCliRun(bunPath, cliPath);
adapter.connect(
  deckCore(
    adapter.ports,
    {
      holdAfter: valueOrThrow(milliseconds(500)),
      staleAfterFailures: 2,
    },
    wikiDeckControls.map((control) => control.plug(run)),
  ),
  wikiDeckControls.map((control) => control.id),
);
await streamDeck.connect();
