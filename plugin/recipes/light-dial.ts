import {
  controlId,
  ignore,
  layoutKey,
  layoutPath,
  textStripCard,
  valueOrThrow,
  withStale,
} from "deck-kit";
import type {
  Clicks,
  DialRecipe,
  Intent,
  NoView,
  StripCard,
  ViewSlot,
} from "deck-kit";

export type LightState =
  | { readonly roomName: string; readonly power: "off" }
  | { readonly roomName: string; readonly power: "restoring" }
  | {
      readonly roomName: string;
      readonly power: "on";
      readonly brightness: number;
    };

export const lightDialId = valueOrThrow(
  controlId("com.example.wikideck.light"),
);

const cardLayout = valueOrThrow(layoutPath("layouts/light-card.json"));
const roomKey = valueOrThrow(layoutKey("room"));
const levelKey = valueOrThrow(layoutKey("level"));
const barKey = valueOrThrow(layoutKey("bar"));
const statusKey = valueOrThrow(layoutKey("status"));
const minBrightness = 1;
const maxBrightness = 100;
const normalStep = 5;
const fineStep = 1;

const noViewSlot: ViewSlot<NoView> = {
  parse: () => ({ kind: "none" }),
  save: () => ({}),
  panel: { kind: "none" },
};

function clampBrightness(value: number): number {
  return Math.min(maxBrightness, Math.max(minBrightness, value));
}

function turnBy(
  state: LightState,
  delta: Clicks,
  step: number,
): Intent<LightState, NoView> {
  if (delta === 0) return { kind: "none" };
  switch (state.power) {
    case "off": {
      if (delta < 0) return { kind: "none" };
      const brightness = clampBrightness(minBrightness + (delta - 1) * step);
      return {
        kind: "send",
        target: { roomName: state.roomName, power: "on", brightness },
      };
    }
    case "restoring":
      return { kind: "none" };
    case "on": {
      const raw = state.brightness + delta * step;
      if (raw < minBrightness)
        return {
          kind: "send",
          target: { roomName: state.roomName, power: "off" },
        };
      const brightness = clampBrightness(raw);
      return brightness === state.brightness
        ? { kind: "none" }
        : {
            kind: "send",
            target: { roomName: state.roomName, power: "on", brightness },
          };
    }
    default:
      return state satisfies never;
  }
}

function pressLight(state: LightState): Intent<LightState, NoView> {
  switch (state.power) {
    case "off":
      return {
        kind: "send",
        target: { roomName: state.roomName, power: "restoring" },
      };
    case "on":
    case "restoring":
      return {
        kind: "send",
        target: { roomName: state.roomName, power: "off" },
      };
    default:
      return state satisfies never;
  }
}

function lightStripCard(
  room: string,
  level: string,
  bar: number,
  status: string,
): StripCard {
  return textStripCard(cardLayout, [
    [roomKey, room],
    [levelKey, level],
    [barKey, bar],
    [statusKey, status],
  ]);
}

function freshCard(state: LightState): StripCard {
  switch (state.power) {
    case "off":
      return lightStripCard(state.roomName, "Off", 0, "");
    case "restoring":
      return lightStripCard(state.roomName, "On", 0, "");
    case "on":
      return lightStripCard(
        state.roomName,
        `${String(state.brightness)}%`,
        state.brightness,
        "",
      );
    default:
      return state satisfies never;
  }
}

function markStale(card: StripCard): StripCard {
  const next = new Map(card.values);
  next.set(statusKey, "Offline");
  return { layout: card.layout, values: next };
}

export const lightDial = {
  kind: "dial",
  view: noViewSlot,
  turn: (state, _view, delta) => turnBy(state, delta, normalStep),
  pressedTurn: (state, _view, delta) => turnBy(state, delta, fineStep),
  press: pressLight,
  tap: ignore,
  longTouch: ignore,
  card: withStale({
    fresh: freshCard,
    unread: lightStripCard("Light", "", 0, ""),
    offline: lightStripCard("Light", "Offline", 0, "Offline"),
    markStale,
  }),
  hints: {
    turn: "Adjust brightness",
    press: "Switch off or restore",
    touch: "No action",
    longTouch: "No action",
  },
} as const satisfies DialRecipe<LightState, NoView>;
