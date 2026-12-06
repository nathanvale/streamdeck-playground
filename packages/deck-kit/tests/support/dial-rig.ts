import {
  actionId,
  causeCode,
  clicks,
  controlId,
  deviceId,
  layoutKey,
  layoutPath,
  milliseconds,
  valueOrThrow,
} from "../../contract/brands.ts";
import type { ActionId, ControlId, StripCard } from "../../index.ts";
import { deckCore, plug } from "../../index.ts";
import type {
  CallTrace,
  DeckCopy,
  DeckCore,
  DeckInput,
  DeckLog,
  DialRecipe,
  NoView,
} from "../../index.ts";
import { fakeClock, fakeConnector, fakeSurface } from "../../testing/index.ts";
import type {
  FakeClock,
  FakeConnector,
  FakeSurface,
} from "../../testing/index.ts";

type Level = { readonly level: number; readonly label: string };
type DialRig = {
  readonly core: DeckCore;
  readonly clock: FakeClock;
  readonly surface: FakeSurface;
  readonly connector: FakeConnector<Level>;
  readonly logs: Array<DeckLog>;
  readonly shownLabel: (copy: ActionId) => string | number | undefined;
  readonly placed: (level?: number) => Promise<DeckCopy>;
};

export const dialId: ControlId = valueOrThrow(controlId("test.level-dial"));
export const stripLayout = valueOrThrow(layoutPath("layouts/level.json"));
export const labelKey = valueOrThrow(layoutKey("label"));
const levelKey = valueOrThrow(layoutKey("level"));
export const recordedTrace: CallTrace = {
  kind: "unrecorded",
  causeCode: valueOrThrow(causeCode("DOMAIN_LIGHT_REFUSED")),
  why: "unavailable",
};
export const timeoutTrace: CallTrace = {
  kind: "noAnswer",
  why: "timeout",
};
export const dialHints = {
  turn: "Step by 5",
  press: "Reset",
  touch: "Inspect",
  longTouch: "Hold",
};

function stripCard(label: string, level: number): StripCard {
  return {
    layout: stripLayout,
    values: new Map<typeof labelKey, string | number>([
      [labelKey, label],
      [levelKey, level],
    ]),
  };
}

function levelDial(
  options: {
    readonly onTap?: (x: number, y: number) => void;
    readonly onLongTouch?: (x: number, y: number) => void;
  } = {},
): DialRecipe<Level, NoView> {
  return {
    kind: "dial",
    view: {
      parse: () => ({ kind: "none" }),
      save: () => ({}),
      panel: { kind: "none" },
    },
    turn: (state, _view, delta) => {
      const next = Math.max(0, Math.min(100, state.level + delta * 5));
      return next === state.level
        ? { kind: "none" }
        : { kind: "send", target: { level: next, label: `v${String(next)}` } };
    },
    pressedTurn: (state, _view, delta) => {
      const next = Math.max(0, Math.min(100, state.level + delta));
      return next === state.level
        ? { kind: "none" }
        : { kind: "send", target: { level: next, label: `v${String(next)}` } };
    },
    press: () => ({ kind: "send", target: { level: 0, label: "off" } }),
    tap: (_state, _view, at) => {
      options.onTap?.(at.x, at.y);
      return { kind: "none" };
    },
    longTouch: (_state, _view, at) => {
      options.onLongTouch?.(at.x, at.y);
      return { kind: "none" };
    },
    card: (reading) => {
      if (reading.kind === "unread") return stripCard("reading", 0);
      if (reading.kind === "failing") return stripCard("offline", 0);
      const label =
        reading.freshness === "stale"
          ? `${reading.state.label}-stale`
          : reading.state.label;
      return stripCard(label, reading.state.level);
    },
    hints: dialHints,
  };
}

export function dialCopy(id: string): DeckCopy {
  return {
    id: valueOrThrow(actionId(id)),
    device: valueOrThrow(deviceId("device-1")),
    control: dialId,
    saved: {},
  };
}

export function dialRig(
  options: {
    readonly onTap?: (x: number, y: number) => void;
    readonly onLongTouch?: (x: number, y: number) => void;
  } = {},
): DialRig {
  const clock = fakeClock(1_000_000);
  const surface = fakeSurface();
  const connector = fakeConnector<Level>({
    id: "lights",
    every: 60000,
    sends: true,
  });
  const logs: Array<DeckLog> = [];
  const recipe = levelDial(options);
  const core = deckCore(
    {
      surface: surface.surface,
      open: () => Promise.resolve({ kind: "opened" }),
      now: clock.now,
      schedule: clock.schedule,
      log: (entry) => {
        logs.push(entry);
      },
    },
    {
      holdAfter: valueOrThrow(milliseconds(500)),
      staleAfterFailures: 2,
    },
    [plug(dialId, connector.connector, recipe)],
  );

  function shownLabel(copy: ActionId): string | number | undefined {
    const drawn = surface.strips.filter((item) => item.copy === copy).at(-1);
    return drawn?.card.values.get(labelKey);
  }

  async function placed(level = 20): Promise<DeckCopy> {
    const copy = dialCopy("dial-a");
    connector.answer({ ok: true, data: { level, label: `v${String(level)}` } });
    await core.appear(copy);
    return copy;
  }

  return { core, clock, surface, connector, logs, shownLabel, placed };
}

export function turnInput(
  count: number,
  dial: "released" | "pushedIn" = "released",
): DeckInput {
  return {
    kind: "turn" as const,
    clicks: valueOrThrow(clicks(count)),
    dial,
  };
}
