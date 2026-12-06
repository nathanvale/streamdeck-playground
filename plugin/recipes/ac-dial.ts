import {
  controlId,
  ignore,
  layoutKey,
  layoutPath,
  noView,
  textStripCard,
  valueOrThrow,
  withStale,
} from "deck-kit";
import type { Clicks, DialRecipe, Intent, NoView, StripCard } from "deck-kit";

export type AcState =
  | {
      readonly roomName: string;
      readonly mode: "off";
      readonly maxTemperature: number;
      readonly temperatureStep: number;
    }
  | {
      readonly roomName: string;
      readonly mode: "starting";
      readonly maxTemperature: number;
      readonly temperatureStep: number;
    }
  | {
      readonly roomName: string;
      readonly mode: "cool";
      readonly targetTemperature: number;
      readonly maxTemperature: number;
      readonly temperatureStep: number;
    };

export const acDialId = valueOrThrow(controlId("com.example.wikideck.ac"));

const cardFields = {
  layout: valueOrThrow(layoutPath("layouts/ac-card.json")),
  room: valueOrThrow(layoutKey("room")),
  level: valueOrThrow(layoutKey("level")),
  bar: valueOrThrow(layoutKey("bar")),
  status: valueOrThrow(layoutKey("status")),
} as const;
const minTemperature = 16;

function roundTemperature(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampTemperature(value: number, maxTemperature: number): number {
  const aboveMin = Math.max(minTemperature, value);
  return Math.min(maxTemperature, aboveMin);
}

function turnAc(state: AcState, delta: Clicks): Intent<AcState, NoView> {
  if (delta === 0) return { kind: "none" };
  switch (state.mode) {
    case "off":
    case "starting":
      return { kind: "none" };
    case "cool": {
      const next = clampTemperature(
        roundTemperature(
          state.targetTemperature + delta * state.temperatureStep,
        ),
        state.maxTemperature,
      );
      return next === state.targetTemperature
        ? { kind: "none" }
        : {
            kind: "send",
            target: {
              roomName: state.roomName,
              mode: "cool",
              targetTemperature: next,
              maxTemperature: state.maxTemperature,
              temperatureStep: state.temperatureStep,
            },
          };
    }
    default:
      return state satisfies never;
  }
}

function pressAc(state: AcState): Intent<AcState, NoView> {
  switch (state.mode) {
    case "off":
      return {
        kind: "send",
        target: {
          roomName: state.roomName,
          mode: "starting",
          maxTemperature: state.maxTemperature,
          temperatureStep: state.temperatureStep,
        },
      };
    case "cool":
    case "starting":
      return {
        kind: "send",
        target: {
          roomName: state.roomName,
          mode: "off",
          maxTemperature: state.maxTemperature,
          temperatureStep: state.temperatureStep,
        },
      };
    default:
      return state satisfies never;
  }
}

function barPercent(targetTemperature: number, maxTemperature: number): number {
  const span = maxTemperature - minTemperature;
  if (span <= 0) return 100;
  const ratio = (targetTemperature - minTemperature) / span;
  return Math.min(100, Math.max(0, Math.round(ratio * 100)));
}

function acStripCard(
  room: string,
  level: string,
  bar: number,
  status: string,
): StripCard {
  return textStripCard(cardFields.layout, [
    [cardFields.room, room],
    [cardFields.level, level],
    [cardFields.bar, bar],
    [cardFields.status, status],
  ]);
}

function freshCard(state: AcState): StripCard {
  switch (state.mode) {
    case "off":
      return acStripCard(state.roomName, "Off", 0, "");
    case "starting":
      return acStripCard(state.roomName, "Cool", 0, "");
    case "cool":
      return acStripCard(
        state.roomName,
        `${String(state.targetTemperature)}°C`,
        barPercent(state.targetTemperature, state.maxTemperature),
        "",
      );
    default:
      return state satisfies never;
  }
}

function markStale(card: StripCard): StripCard {
  return {
    layout: card.layout,
    values: new Map([...card.values, [cardFields.status, "Offline"]]),
  };
}

export const acDial = {
  kind: "dial",
  view: noView,
  turn: (state, _view, delta) => turnAc(state, delta),
  pressedTurn: (state, _view, delta) => turnAc(state, delta),
  press: pressAc,
  tap: ignore,
  longTouch: ignore,
  card: withStale({
    fresh: freshCard,
    unread: acStripCard("AC", "", 0, ""),
    offline: acStripCard("AC", "Offline", 0, "Offline"),
    markStale,
  }),
  hints: {
    turn: "Adjust target temperature",
    press: "Switch cooling on or off",
    touch: "No action",
    longTouch: "No action",
  },
} as const satisfies DialRecipe<AcState, NoView>;
