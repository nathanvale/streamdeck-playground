import {
  deckCore,
  ignore,
  layoutKey,
  layoutPath,
  noteLink,
  plug,
  svgMarkup,
  textStripCard,
  valueOrThrow,
} from "../../index.ts";
import type {
  Connector,
  DeckCopy,
  DeckCore,
  DeckCorePorts,
  DeckLog,
  DeckTiming,
  DialRecipe,
  Intent,
  KeyCard,
  KeyRecipe,
  NoteLink,
  OpenOutcome,
  Plug,
  SharedReading,
} from "../../index.ts";
import {
  actionId,
  controlId,
  deviceId,
  milliseconds,
} from "../../contract/brands.ts";
import type { ActionId, ControlId } from "../../contract/brands.ts";
import { fakeClock, fakeConnector, fakeSurface } from "../../testing/index.ts";
import type {
  FakeAnswer,
  FakeClock,
  FakeConnector,
  FakeSurface,
} from "../../testing/index.ts";

export type Roster = { readonly name: string };
type Step = { readonly step: number };

export const keyId: ControlId = valueOrThrow(controlId("test.step-key"));
export const otherKeyId: ControlId = valueOrThrow(controlId("test.other-key"));
export const unknownKeyId: ControlId = valueOrThrow(controlId("test.missing"));
export const noteOf: NoteLink = valueOrThrow(
  noteLink("obsidian://open?vault=Demo&file=Ada%20Lovelace"),
);
export const ada: Roster = { name: "Ada" };
export const grace: Roster = { name: "Grace" };
export const holdAfter = 500;
export const every = 60000;

function stepOf(saved: unknown): number {
  if (typeof saved !== "object" || saved === null) return 0;
  const found: unknown = Object.hasOwn(saved, "step")
    ? Reflect.get(saved, "step")
    : undefined;
  return typeof found === "number" ? found : 0;
}

function card(reading: SharedReading<Roster>, view: Step): KeyCard {
  const label =
    reading.kind === "unread"
      ? "Reading"
      : reading.kind === "failing"
        ? "Offline"
        : `${reading.state.name} ${String(view.step)}${reading.freshness === "stale" ? " Offline" : ""}`;
  return { image: valueOrThrow(svgMarkup(`<svg>${label}</svg>`)) };
}

export const stepKey: KeyRecipe<Roster, Step> = {
  kind: "key",
  view: {
    parse: (saved) => ({ step: stepOf(saved) }),
    save: (view) => ({ step: view.step }),
    panel: { kind: "none" },
  },
  press: () => ({ kind: "open", link: noteOf }),
  hold: (_shared, view) => ({ kind: "view", next: { step: view.step + 1 } }),
  card,
};

export function keyWith(
  intents: Partial<{
    press: Intent<Roster, Step>;
    hold: Intent<Roster, Step>;
  }>,
): KeyRecipe<Roster, Step> {
  return {
    ...stepKey,
    press: () => intents.press ?? { kind: "none" },
    hold: () => intents.hold ?? { kind: "none" },
  };
}

export const dialRecipe: DialRecipe<Roster, Step> = {
  kind: "dial",
  view: stepKey.view,
  turn: ignore,
  pressedTurn: ignore,
  press: ignore,
  tap: ignore,
  longTouch: ignore,
  card: () =>
    textStripCard(valueOrThrow(layoutPath("layouts/t.json")), [
      [valueOrThrow(layoutKey("k")), "v"],
    ]),
  hints: { turn: "", press: "", touch: "", longTouch: "" },
};

export function copyOf(
  id: string,
  options: { readonly control?: ControlId; readonly saved?: unknown } = {},
): DeckCopy {
  return {
    id: valueOrThrow(actionId(id)),
    device: valueOrThrow(deviceId("device-1")),
    control: options.control ?? keyId,
    saved: options.saved ?? {},
  };
}

export function idOf(id: string): ActionId {
  return valueOrThrow(actionId(id));
}

export type Rig = {
  readonly core: DeckCore;
  readonly clock: FakeClock;
  readonly surface: FakeSurface;
  readonly connector: FakeConnector<Roster>;
  readonly logs: Array<DeckLog>;
  readonly opened: Array<NoteLink>;
  readonly open: { next: OpenOutcome["kind"] | "rejects" };
  readonly ports: DeckCorePorts;
  readonly timing: DeckTiming;
  readonly placed: (
    copy: DeckCopy,
    answer?: FakeAnswer<Roster>,
  ) => Promise<void>;
};

type RigOptions = {
  readonly staleAfterFailures?: number;
  readonly recipe?: KeyRecipe<Roster, Step>;
  readonly plugs?: (made: {
    readonly connector: Connector<Roster>;
    readonly plug: Plug;
  }) => ReadonlyArray<Plug>;
};

function timingOf(staleAfterFailures: number): DeckTiming {
  return {
    holdAfter: valueOrThrow(milliseconds(holdAfter)),
    staleAfterFailures,
  };
}

function portsOf(parts: {
  readonly surface: FakeSurface;
  readonly clock: FakeClock;
  readonly logs: Array<DeckLog>;
  readonly opened: Array<NoteLink>;
  readonly open: Rig["open"];
}): DeckCorePorts {
  return {
    surface: parts.surface.surface,
    open: (link) => {
      parts.opened.push(link);
      return parts.open.next === "rejects"
        ? Promise.reject(new Error("The open port rejects."))
        : Promise.resolve({ kind: parts.open.next });
    },
    now: parts.clock.now,
    schedule: parts.clock.schedule,
    log: (event) => {
      parts.logs.push(event);
    },
  };
}

export function rig(options: RigOptions = {}): Rig {
  const clock = fakeClock(1_000_000);
  const surface = fakeSurface();
  const connector = fakeConnector<Roster>({ id: "people", every });
  const logs: Array<DeckLog> = [];
  const opened: Array<NoteLink> = [];
  const open: Rig["open"] = { next: "opened" };
  const ports = portsOf({ surface, clock, logs, opened, open });
  const timing = timingOf(options.staleAfterFailures ?? 2);
  const made = plug(keyId, connector.connector, options.recipe ?? stepKey);
  const plugs = options.plugs?.({ connector: connector.connector, plug: made });
  const core = deckCore(ports, timing, plugs ?? [made]);
  return {
    core,
    clock,
    surface,
    connector,
    logs,
    opened,
    open,
    ports,
    timing,
    placed: async (copy, answer = { ok: true, data: ada }) => {
      connector.answer(answer);
      await core.appear(copy);
    },
  };
}

export async function press(
  rigged: Rig,
  copy: ActionId,
  heldFor = 0,
): Promise<void> {
  await rigged.core.input(copy, { kind: "keyDown" });
  await rigged.clock.advance(heldFor);
  await rigged.core.input(copy, { kind: "keyUp" });
}

export async function settle(): Promise<void> {
  for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
}
