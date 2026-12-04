import { action, SingletonAction } from "@elgato/streamdeck";
import type {
  DialRotateEvent,
  DialUpEvent,
  TouchTapEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import { actionId } from "./brands.ts";
import {
  forwardDialDisappear,
  forwardDialPress,
  forwardDialRotate,
  forwardStripTap,
} from "./dial-action.ts";
import type { DialEngine } from "./dial-engine.ts";
import type { LightCard } from "./light-card.ts";
import type { LightState } from "./light-connector.ts";

type LightSettings = Record<string, never>;

@action({ UUID: "com.example.wikideck.light" })
export class LightAction extends SingletonAction<LightSettings> {
  readonly #dial: DialEngine<LightState, LightCard, LightState>;

  constructor(dial: DialEngine<LightState, LightCard, LightState>) {
    super();
    this.#dial = dial;
  }

  override async onWillAppear(
    event: WillAppearEvent<LightSettings>,
  ): Promise<void> {
    const placed = event.action;
    if (!placed.isDial()) return;
    const id = actionId(placed.id);
    if (!id.ok) return;
    await this.#dial.appear({
      id: id.value,
      setFeedbackLayout: (layout) => placed.setFeedbackLayout(layout),
      setFeedback: (card) => placed.setFeedback(card),
      saveRemembered: () => Promise.resolve(),
    });
  }

  override onWillDisappear(event: WillDisappearEvent<LightSettings>): void {
    forwardDialDisappear(this.#dial, event);
  }

  override async onDialRotate(
    event: DialRotateEvent<LightSettings>,
  ): Promise<void> {
    await forwardDialRotate(this.#dial, event);
  }

  override async onDialUp(event: DialUpEvent<LightSettings>): Promise<void> {
    await forwardDialPress(this.#dial, event);
  }

  override async onTouchTap(
    event: TouchTapEvent<LightSettings>,
  ): Promise<void> {
    await forwardStripTap(this.#dial, event);
  }
}
