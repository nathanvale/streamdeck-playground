import {
  controlId,
  ignore,
  noView,
  svgKeyImage,
  textKeyCard,
  toggle,
  valueOrThrow,
  withStale,
} from "deck-kit";
import type { Intent, KeyCard, KeyRecipe, NoView } from "deck-kit";

export type LightKeyState =
  | { readonly roomName: string; readonly power: "off" }
  | { readonly roomName: string; readonly power: "restoring" }
  | {
      readonly roomName: string;
      readonly power: "on";
      readonly brightness: number;
    };

export const lightKeyId = valueOrThrow(
  controlId("com.example.wikideck.light-key"),
);

const offlineMark =
  '<text x="72" y="124" text-anchor="middle" font-family="Helvetica, Arial, sans-serif" font-size="16" fill="#f0b429">Offline</text>';

function isOn(state: LightKeyState): boolean {
  return state.power !== "off";
}

function switchOff(state: LightKeyState): Intent<LightKeyState, NoView> {
  return {
    kind: "send",
    target: { roomName: state.roomName, power: "off" },
  };
}

function restoreOn(state: LightKeyState): Intent<LightKeyState, NoView> {
  return {
    kind: "send",
    target: { roomName: state.roomName, power: "restoring" },
  };
}

function freshCard(state: LightKeyState): KeyCard {
  switch (state.power) {
    case "off":
      return textKeyCard({
        title: state.roomName,
        detail: "Off",
        mark: "none",
      });
    case "restoring":
      return textKeyCard({ title: state.roomName, detail: "On", mark: "none" });
    case "on":
      return textKeyCard({
        title: state.roomName,
        detail: `${String(state.brightness)}%`,
        mark: "none",
      });
    default:
      return state satisfies never;
  }
}

function markStale(card: KeyCard): KeyCard {
  return {
    image: svgKeyImage(card.image.replace("</svg>", `${offlineMark}</svg>`)),
  };
}

export const lightKey = {
  kind: "key",
  view: noView,
  press: toggle(isOn, switchOff, restoreOn),
  hold: ignore,
  card: withStale({
    fresh: freshCard,
    unread: textKeyCard({ title: "Light", detail: "Reading", mark: "none" }),
    offline: textKeyCard({ title: "Light", detail: "Offline", mark: "none" }),
    markStale,
  }),
} as const satisfies KeyRecipe<LightKeyState, NoView>;
