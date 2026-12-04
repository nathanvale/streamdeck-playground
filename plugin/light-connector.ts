import {
  brightnessPercent,
  maxBrightnessPercent,
  minBrightnessPercent,
} from "../src/light-brands.ts";
import type { BrightnessPercent } from "../src/light-brands.ts";
import { brightnessStep, milliseconds } from "./brands.ts";
import type { BrightnessStep, Clicks, Milliseconds } from "./brands.ts";
import type {
  Connector,
  ConnectorErrorKind,
  ConnectorResult,
  TurnResult,
} from "./dial-engine.ts";
import { lightCard } from "./light-card.ts";
import type { LightCard } from "./light-card.ts";

export type LightState =
  | { readonly roomName: string; readonly power: "off" }
  | { readonly roomName: string; readonly power: "restoring" }
  | {
      readonly roomName: string;
      readonly power: "on";
      readonly brightness: BrightnessPercent;
    };

export type LightLog =
  | { readonly power: "off" }
  | { readonly power: "on"; readonly brightness: number }
  | { readonly errorKind: ConnectorErrorKind };

type LightConnectorPorts = {
  readonly read: () => Promise<ConnectorResult<LightState>>;
  readonly set: (target: LightState) => Promise<ConnectorResult<LightState>>;
  readonly log: (event: LightLog) => void;
  readonly step?: BrightnessStep;
  readonly sendQuietPeriod?: Milliseconds;
  readonly sendInterval?: Milliseconds;
};

const layoutPath = "layouts/light-card.json";
const initialStep = brightnessStep(5);
if (!initialStep.ok) throw new Error("invalid-default-brightness-step");
export const defaultBrightnessStep: BrightnessStep = initialStep.value;

const initialSendQuietPeriod = milliseconds(300);
if (!initialSendQuietPeriod.ok) {
  throw new Error("invalid-default-send-quiet-period");
}
export const defaultSendQuietPeriod: Milliseconds =
  initialSendQuietPeriod.value;

const initialSendInterval = milliseconds(300);
if (!initialSendInterval.ok) {
  throw new Error("invalid-default-send-interval");
}
export const defaultSendInterval: Milliseconds = initialSendInterval.value;

function clampBrightness(value: number): BrightnessPercent {
  const clamped = Math.min(
    maxBrightnessPercent,
    Math.max(minBrightnessPercent, value),
  );
  const branded = brightnessPercent(clamped);
  if (!branded.ok) throw new Error("invalid-clamped-brightness");
  return branded.value;
}

export function turnLight(
  state: LightState,
  delta: Clicks,
  step: BrightnessStep = defaultBrightnessStep,
): TurnResult<LightState> {
  if (delta === 0) return { kind: "unchanged" };
  switch (state.power) {
    case "off": {
      if (delta < 0) return { kind: "unchanged" };
      const target = clampBrightness(
        minBrightnessPercent + (delta - 1) * step,
      );
      return {
        kind: "changed",
        next: {
          roomName: state.roomName,
          power: "on",
          brightness: target,
        },
      };
    }
    case "restoring": {
      const target =
        delta > 0
          ? clampBrightness(minBrightnessPercent + (delta - 1) * step)
          : clampBrightness(minBrightnessPercent);
      return {
        kind: "changed",
        next: {
          roomName: state.roomName,
          power: "on",
          brightness: target,
        },
      };
    }
    case "on": {
      const raw = state.brightness.value + delta * step;
      if (raw < minBrightnessPercent) {
        return {
          kind: "changed",
          next: { roomName: state.roomName, power: "off" },
        };
      }
      const target = clampBrightness(raw);
      if (target.value === state.brightness.value) {
        return { kind: "unchanged" };
      }
      return {
        kind: "changed",
        next: {
          roomName: state.roomName,
          power: "on",
          brightness: target,
        },
      };
    }
    default: {
      const unexpected: never = state satisfies never;
      throw new Error(`unexpected-power:${String(unexpected)}`);
    }
  }
}

function pressLight(state: LightState): TurnResult<LightState> {
  switch (state.power) {
    case "off":
      return {
        kind: "changed",
        next: { roomName: state.roomName, power: "restoring" },
      };
    case "on":
    case "restoring":
      return {
        kind: "changed",
        next: { roomName: state.roomName, power: "off" },
      };
    default: {
      const unexpected: never = state satisfies never;
      throw new Error(`unexpected-power:${String(unexpected)}`);
    }
  }
}

export function lightConnector(
  ports: LightConnectorPorts,
): Connector<LightState, LightCard, LightState> {
  const step = ports.step ?? defaultBrightnessStep;

  return {
    layout: layoutPath,
    fetch: () => ports.read(),
    merge(_current, data) {
      return data;
    },
    onRead(state) {
      switch (state.power) {
        case "off":
          ports.log({ power: "off" });
          return;
        case "restoring":
          return;
        case "on":
          ports.log({ power: "on", brightness: state.brightness.value });
          return;
        default: {
          const unexpected: never = state satisfies never;
          throw new Error(`unexpected-power:${String(unexpected)}`);
        }
      }
    },
    onReadFailure(kind) {
      ports.log({ errorKind: kind });
    },
    turn(state, delta) {
      return turnLight(state, delta, step);
    },
    pressTarget(state) {
      return pressLight(state);
    },
    send(target) {
      return ports.set(target);
    },
    sendGathering: {
      sendQuietPeriod: ports.sendQuietPeriod ?? defaultSendQuietPeriod,
      sendInterval: ports.sendInterval ?? defaultSendInterval,
    },
    press: async () => {},
    tap: async () => {},
    card(copy, _remembered, freshness) {
      return lightCard(copy, freshness);
    },
    remember() {
      return undefined;
    },
  };
}
