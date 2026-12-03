import { streamDeck } from "@elgato/streamdeck";
import { PeopleAction } from "./people-action.ts";
import { PeopleDial } from "./people-dial.ts";
import { openNote, peopleFeedRunner } from "./people-runtime.ts";

const bunPath = process.env.WIKI_DECK_BUN;
const cliPath = process.env.WIKI_DECK_CLI;
if (!bunPath || !cliPath) throw new Error("feed-build-config");
const log = streamDeck.logger.createScope("people");
const dial = new PeopleDial({
  feed: peopleFeedRunner(bunPath, cliPath),
  open: openNote,
  log: (event) => log.info(JSON.stringify(event)),
  schedule: (callback, milliseconds) => {
    const timer = setTimeout(() => {
      void callback();
    }, milliseconds);
    return () => {
      clearTimeout(timer);
    };
  },
});
streamDeck.actions.registerAction(new PeopleAction(dial));
await streamDeck.connect();
