import { streamDeck } from "@elgato/streamdeck";
import { deckCore, milliseconds, sdkAdapter, valueOrThrow } from "deck-kit";
import type { Milliseconds } from "./brands.ts";
import { bunCliRun } from "./connectors/cli-run.ts";
import { DialEngine } from "./dial-engine.ts";
import type { DialEngineLog } from "./dial-engine.ts";
import { LightAction } from "./light-action.ts";
import { lightConnector } from "./light-connector.ts";
import type { LightLog } from "./light-connector.ts";
import { lightCliRunner } from "./light-runtime.ts";
import { PeopleAction } from "./people-action.ts";
import { peopleConnector } from "./people-connector.ts";
import type { PeopleLog } from "./people-connector.ts";
import { openNote, peopleFeedRunner } from "./people-runtime.ts";
import { wikiDeckControls } from "./plugs.ts";

const bunPath = process.env.WIKI_DECK_BUN;
const cliPath = process.env.WIKI_DECK_CLI;
if (!bunPath || !cliPath) throw new Error("feed-build-config");

function scheduleTimer(
  callback: () => Promise<void>,
  delay: Milliseconds,
): () => void {
  const timer = setTimeout(() => {
    void callback();
  }, delay);
  return () => {
    clearTimeout(timer);
  };
}

const peopleLogger = streamDeck.logger.createScope("people");
const logPeople = (event: DialEngineLog | PeopleLog): void => {
  peopleLogger.info(JSON.stringify(event));
};
const peopleDial = new DialEngine(
  {
    log: logPeople,
    schedule: scheduleTimer,
  },
  peopleConnector({
    feed: peopleFeedRunner(bunPath, cliPath),
    open: openNote,
    log: logPeople,
  }),
);

const lightLogger = streamDeck.logger.createScope("light");
const logLight = (event: DialEngineLog | LightLog): void => {
  lightLogger.info(JSON.stringify(event));
};
const lightRunner = lightCliRunner(bunPath, cliPath);
const lightDial = new DialEngine(
  {
    log: logLight,
    schedule: scheduleTimer,
  },
  lightConnector({
    read: lightRunner.read,
    set: lightRunner.set,
    log: logLight,
  }),
);

streamDeck.actions.registerAction(new PeopleAction(peopleDial));
streamDeck.actions.registerAction(new LightAction(lightDial));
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
