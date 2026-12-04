import { actionId, clicks, milliseconds } from "../../plugin/brands.ts";
import type { ActionId, Clicks, Milliseconds } from "../../plugin/brands.ts";
import { DialEngine } from "../../plugin/dial-engine.ts";
import type {
  Connector,
  ConnectorResult,
  DeckActionCopy,
  DialCopyState,
  DialEngineLog,
  SendGathering,
  TapKind,
  TurnResult,
} from "../../plugin/dial-engine.ts";

export type FakeState = { readonly value: number; readonly tag: string };
type FakeCard = { readonly label: string; readonly stale: boolean };

export type Deferred<T> = {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: Error) => void;
};

export function deferred<T>(): Deferred<T> {
  let resolve: (value: T) => void = () => {};
  let reject: (reason: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

export function mustActionId(value: string): ActionId {
  const result = actionId(value);
  if (!result.ok) throw new Error(`invalid actionId: ${value}`);
  return result.value;
}

export async function expectRejectedMessage(
  run: () => Promise<void>,
  expectedMessage: string,
): Promise<void> {
  let caught: unknown;
  try {
    await run();
  } catch (error: unknown) {
    caught = error;
  }
  if (!(caught instanceof Error) || caught.message !== expectedMessage) {
    throw new Error(
      `expected error "${expectedMessage}", got ${String(caught)}`,
    );
  }
}

export function mustClicks(value: number): Clicks {
  const result = clicks(value);
  if (!result.ok) throw new Error(`invalid clicks: ${String(value)}`);
  return result.value;
}

function mustMilliseconds(value: number): Milliseconds {
  const result = milliseconds(value);
  if (!result.ok) throw new Error(`invalid milliseconds: ${String(value)}`);
  return result.value;
}

export function makeSendGathering(
  quietMs: number,
  intervalMs: number,
): SendGathering {
  return {
    sendQuietPeriod: mustMilliseconds(quietMs),
    sendInterval: mustMilliseconds(intervalMs),
  };
}

type ScheduledTimer = {
  readonly id: number;
  readonly dueAt: number;
  readonly callback: () => Promise<void>;
  active: boolean;
};

export function fakeHarness(options?: {
  fetch?: () => Promise<ConnectorResult<FakeState>>;
  merge?: (
    current: DialCopyState<FakeState>,
    data: FakeState,
    remembered: string | undefined,
  ) => FakeState;
  card?: (
    copy: DialCopyState<FakeState>,
    remembered: string | undefined,
    freshness: "fresh" | "stale",
  ) => FakeCard;
  turn?: (state: FakeState, delta: Clicks) => TurnResult<FakeState>;
  pressTarget?: (state: FakeState) => TurnResult<FakeState>;
  send?: (target: FakeState) => Promise<ConnectorResult<FakeState>>;
  sendGathering?: SendGathering;
}) {
  let nextRead: () => Promise<ConnectorResult<FakeState>> = () =>
    Promise.resolve({ ok: true, data: { value: 1, tag: "v1" } });
  let clock = 0;
  let nextTimerId = 1;
  const timers: ScheduledTimer[] = [];
  const logs: DialEngineLog[] = [];
  const readEvents: string[] = [];
  const scheduled = new Set<() => Promise<void>>();
  const delays: Milliseconds[] = [];
  const pressed: FakeState[] = [];
  const tapped: Array<{ state: FakeState; kind: TapKind }> = [];
  const connector: Connector<FakeState, FakeCard> = {
    layout: "layouts/fake.json",
    fetch: () => (options?.fetch ? options.fetch() : nextRead()),
    merge: (current, data, remembered) =>
      options?.merge ? options.merge(current, data, remembered) : data,
    onRead: (data) => {
      readEvents.push(`ok:${data.tag}`);
    },
    onReadFailure: (kind) => {
      readEvents.push(`fail:${kind}`);
    },
    turn: (state, delta) =>
      options?.turn
        ? options.turn(state, delta)
        : delta === 0
          ? { kind: "unchanged" }
          : {
              kind: "changed",
              next: {
                value: state.value + delta,
                tag: `v${String(state.value + delta)}`,
              },
            },
    press: (state) => {
      pressed.push(state);
      return Promise.resolve();
    },
    tap: (state, kind) => {
      tapped.push({ state, kind });
      return Promise.resolve();
    },
    card: (copy, remembered, freshness) =>
      options?.card
        ? options.card(copy, remembered, freshness)
        : {
            label:
              copy.kind === "read" ? copy.state.tag : (remembered ?? "empty"),
            stale: freshness === "stale",
          },
    remember: (state) => state.tag,
    ...(options?.pressTarget ? { pressTarget: options.pressTarget } : {}),
    ...(options?.send ? { send: options.send } : {}),
    ...(options?.sendGathering ? { sendGathering: options.sendGathering } : {}),
  };
  const engine = new DialEngine(
    {
      log: (event) => logs.push(event),
      schedule: (callback, delay) => {
        const entry: ScheduledTimer = {
          id: nextTimerId,
          dueAt: clock + delay,
          callback,
          active: true,
        };
        nextTimerId += 1;
        timers.push(entry);
        scheduled.add(callback);
        delays.push(delay);
        return () => {
          entry.active = false;
          scheduled.delete(callback);
        };
      },
    },
    connector,
  );
  function makeCopy(
    rawId: string,
    overrides?: Partial<DeckActionCopy<FakeCard>>,
  ) {
    const id = mustActionId(rawId);
    const cards: FakeCard[] = [];
    const layouts: string[] = [];
    const saved: string[] = [];
    const cardWaiters: Array<{ label: string; resolve: () => void }> = [];
    const notifyWaiters = (label: string): void => {
      for (let index = cardWaiters.length - 1; index >= 0; index -= 1) {
        const waiter = cardWaiters[index];
        if (waiter && waiter.label === label) {
          cardWaiters.splice(index, 1);
          waiter.resolve();
        }
      }
    };
    const action: DeckActionCopy<FakeCard> = {
      id,
      setFeedbackLayout: (layout) => {
        layouts.push(layout);
        return Promise.resolve();
      },
      setFeedback: (card) => {
        cards.push(card);
        notifyWaiters(card.label);
        return Promise.resolve();
      },
      saveRemembered: (value) => {
        saved.push(value);
        return Promise.resolve();
      },
      ...overrides,
    };
    const waitForCard = (label: string): Promise<void> => {
      if (cards.at(-1)?.label === label) return Promise.resolve();
      return new Promise<void>((resolve) => {
        cardWaiters.push({ label, resolve });
      });
    };
    return { id, action, cards, layouts, saved, waitForCard };
  }
  async function advance(ms: number): Promise<void> {
    const target = clock + ms;
    while (true) {
      let earliest: ScheduledTimer | undefined;
      for (const timer of timers) {
        if (!timer.active || timer.dueAt > target) continue;
        if (
          earliest === undefined ||
          timer.dueAt < earliest.dueAt ||
          (timer.dueAt === earliest.dueAt && timer.id < earliest.id)
        ) {
          earliest = timer;
        }
      }
      if (earliest === undefined) break;
      earliest.active = false;
      scheduled.delete(earliest.callback);
      clock = earliest.dueAt;
      await earliest.callback();
    }
    clock = target;
  }
  return {
    engine,
    makeCopy,
    logs,
    readEvents,
    scheduled,
    delays,
    pressed,
    tapped,
    advance,
    setRead: (fn: () => Promise<ConnectorResult<FakeState>>) => {
      nextRead = fn;
    },
    tick: async () => {
      const callbacks = [...scheduled];
      scheduled.clear();
      for (const timer of timers) timer.active = false;
      for (const callback of callbacks) await callback();
    },
  };
}
