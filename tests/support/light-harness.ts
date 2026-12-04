import { actionId, clicks, milliseconds } from "../../plugin/brands.ts";
import type { ActionId, Clicks, Milliseconds } from "../../plugin/brands.ts";
import type { DeckActionCopy } from "../../plugin/dial-engine.ts";
import type { LightCard } from "../../plugin/light-card.ts";
import { brightnessPercent } from "../../src/light-brands.ts";
import type { BrightnessPercent } from "../../src/light-brands.ts";

export function mustActionId(value: string): ActionId {
  const result = actionId(value);
  if (!result.ok) throw new Error(`invalid actionId: ${value}`);
  return result.value;
}

export function mustClicks(value: number): Clicks {
  const result = clicks(value);
  if (!result.ok) throw new Error(`invalid clicks: ${String(value)}`);
  return result.value;
}

export function mustPercent(value: number): BrightnessPercent {
  const result = brightnessPercent(value);
  if (!result.ok) throw new Error(`invalid brightness: ${String(value)}`);
  return result.value;
}

export function mustMilliseconds(value: number): Milliseconds {
  const result = milliseconds(value);
  if (!result.ok) throw new Error(`invalid milliseconds: ${String(value)}`);
  return result.value;
}

export function makeLightCopy(rawId: string) {
  const id = mustActionId(rawId);
  const cards: LightCard[] = [];
  const saved: string[] = [];
  let waitResolve: (() => void) | undefined;
  let waitLevel = "";
  const action: DeckActionCopy<LightCard> = {
    id,
    setFeedbackLayout: () => Promise.resolve(),
    setFeedback: (card) => {
      cards.push(card);
      if (card.level === waitLevel && waitResolve) {
        const done = waitResolve;
        waitResolve = undefined;
        done();
      }
      return Promise.resolve();
    },
    saveRemembered: (value) => {
      saved.push(value);
      return Promise.resolve();
    },
  };
  const waitForLevel = (level: string): Promise<void> => {
    if (cards.at(-1)?.level === level) return Promise.resolve();
    return new Promise<void>((resolve) => {
      waitLevel = level;
      waitResolve = resolve;
    });
  };
  return { id, action, cards, saved, waitForLevel };
}
