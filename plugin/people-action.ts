import { action, SingletonAction } from "@elgato/streamdeck";
import type {
  DialRotateEvent,
  DialUpEvent,
  TouchTapEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import type { PeopleFeed } from "../src/people-feed.ts";
import type { DialEngine } from "./dial-engine.ts";
import type { PeopleState } from "./people-connector.ts";
import type { PersonCard } from "./person-card.ts";

type PeopleSettings = { currentPerson?: string };

@action({ UUID: "com.example.wikideck.people" })
export class PeopleAction extends SingletonAction<PeopleSettings> {
  readonly #dial: DialEngine<PeopleState, PersonCard, PeopleFeed>;
  constructor(dial: DialEngine<PeopleState, PersonCard, PeopleFeed>) {
    super();
    this.#dial = dial;
  }

  override async onWillAppear(
    event: WillAppearEvent<PeopleSettings>,
  ): Promise<void> {
    const placed = event.action;
    if (!placed.isDial()) return;
    await this.#dial.appear(
      {
        id: placed.id,
        setFeedbackLayout: (layout) => placed.setFeedbackLayout(layout),
        setFeedback: (card) => placed.setFeedback(card),
        saveRemembered: (currentPerson) =>
          placed.setSettings({ ...event.payload.settings, currentPerson }),
      },
      event.payload.settings.currentPerson,
    );
  }

  override onWillDisappear(event: WillDisappearEvent<PeopleSettings>): void {
    this.#dial.disappear(event.action.id);
  }
  override async onDialRotate(
    event: DialRotateEvent<PeopleSettings>,
  ): Promise<void> {
    await this.#dial.turn(event.action.id, event.payload.ticks);
  }
  override async onDialUp(event: DialUpEvent<PeopleSettings>): Promise<void> {
    await this.#dial.dialPress(event.action.id);
  }
  override async onTouchTap(
    event: TouchTapEvent<PeopleSettings>,
  ): Promise<void> {
    await this.#dial.stripTap(event.action.id, event.payload.hold);
  }
}
