import { action, SingletonAction } from "@elgato/streamdeck";
import type {
  DialRotateEvent,
  DialUpEvent,
  TouchTapEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import type { PeopleFeed } from "../src/people-feed.ts";
import { actionId } from "./brands.ts";
import {
  forwardDialDisappear,
  forwardDialPress,
  forwardDialRotate,
  forwardStripTap,
} from "./dial-action.ts";
import type { DialEngine } from "./dial-engine.ts";
import type { PeopleState } from "./people-connector.ts";
import type { PersonCard } from "./person-card.ts";

type PeopleSettings = { currentPerson?: string };

type ParsedPeopleSettings = {
  readonly currentPerson?: string;
};

function parsePeopleSettings(raw: unknown): ParsedPeopleSettings {
  if (typeof raw !== "object" || raw === null) return {};
  const currentPerson: unknown = Reflect.get(raw, "currentPerson");
  return typeof currentPerson === "string" ? { currentPerson } : {};
}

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
    const id = actionId(placed.id);
    if (!id.ok) return;
    const settings = parsePeopleSettings(event.payload.settings);
    await this.#dial.appear(
      {
        id: id.value,
        setFeedbackLayout: (layout) => placed.setFeedbackLayout(layout),
        setFeedback: (card) => placed.setFeedback(card),
        saveRemembered: (currentPerson) =>
          placed.setSettings({ currentPerson }),
      },
      settings.currentPerson,
    );
  }

  override onWillDisappear(event: WillDisappearEvent<PeopleSettings>): void {
    forwardDialDisappear(this.#dial, event);
  }

  override async onDialRotate(
    event: DialRotateEvent<PeopleSettings>,
  ): Promise<void> {
    await forwardDialRotate(this.#dial, event);
  }

  override async onDialUp(event: DialUpEvent<PeopleSettings>): Promise<void> {
    await forwardDialPress(this.#dial, event);
  }

  override async onTouchTap(
    event: TouchTapEvent<PeopleSettings>,
  ): Promise<void> {
    await forwardStripTap(this.#dial, event);
  }
}
