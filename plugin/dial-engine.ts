import { milliseconds } from "./brands.ts";
import type { ActionId, Clicks, Milliseconds } from "./brands.ts";
import {
  assertNever,
  nextSendOnGatheredTurn,
  nextSendOnImmediateTurn,
  shownState,
} from "./dial-send-state.ts";
import type {
  CopyReading,
  DialCopyState,
  SendProgress,
} from "./dial-send-state.ts";

export type { DialCopyState };

export type ConnectorErrorKind = "feed" | "setting" | "token" | "unreachable" | "refused";

export type ConnectorResult<Value> =
  | { readonly ok: true; readonly data: Value }
  | { readonly ok: false; readonly kind: ConnectorErrorKind };

export type DialEngineLog = {
  readonly errorKind: "display" | ConnectorErrorKind;
};

export type TapKind = "short" | "long";
export type CardFreshness = "fresh" | "stale";

export type TurnResult<State> =
  | { readonly kind: "unchanged" }
  | { readonly kind: "changed"; readonly next: State };

type DialEnginePorts = {
  readonly log: (event: DialEngineLog) => void;
  readonly schedule: (
    callback: () => Promise<void>,
    delay: Milliseconds,
  ) => () => void;
};

export type DeckActionCopy<Card> = {
  readonly id: ActionId;
  readonly setFeedbackLayout: (layout: string) => Promise<void>;
  readonly setFeedback: (card: Card) => Promise<void>;
  readonly saveRemembered: (value: string) => Promise<void>;
};

export type SendGathering = {
  readonly sendQuietPeriod: Milliseconds;
  readonly sendInterval: Milliseconds;
};

export type Connector<State, Card, Data = State> = {
  readonly layout: string;
  readonly fetch: () => Promise<ConnectorResult<Data>>;
  readonly merge: (
    current: DialCopyState<State>,
    data: Data,
    remembered: string | undefined,
  ) => State;
  readonly onRead?: (data: Data) => void;
  readonly onReadFailure?: (kind: ConnectorErrorKind) => void;
  readonly turn: (state: State, delta: Clicks) => TurnResult<State>;
  readonly pressTarget?: (state: State) => TurnResult<State>;
  readonly send?: (target: State) => Promise<ConnectorResult<State>>;
  readonly sendGathering?: SendGathering;
  readonly press: (state: State) => Promise<void>;
  readonly tap: (state: State, kind: TapKind) => Promise<void>;
  readonly card: (
    copy: DialCopyState<State>,
    remembered: string | undefined,
    freshness: CardFreshness,
  ) => Card;
  readonly remember: (state: State) => string | undefined;
};

const defaultRefresh = milliseconds(60_000);
if (!defaultRefresh.ok) throw new Error("invalid-refresh-milliseconds");
const refreshMilliseconds: Milliseconds = defaultRefresh.value;
const staleFailureThreshold = 2;

type DialCopy<State, Card> = {
  readonly action: DeckActionCopy<Card>;
  reading: CopyReading<State>;
  readonly remembered: string | undefined;
  savedRemembered: string | undefined;
  failures: number;
  settledSends: number;
  card: string | undefined;
  cancel: (() => void) | undefined;
  cancelQuiet: (() => void) | undefined;
  cancelInterval: (() => void) | undefined;
  fetching: boolean;
  rendering: Promise<void>;
};

export class DialEngine<State, Card, Data = State> {
  readonly #ports: DialEnginePorts;
  readonly #connector: Connector<State, Card, Data>;
  readonly #copies = new Map<ActionId, DialCopy<State, Card>>();

  constructor(ports: DialEnginePorts, connector: Connector<State, Card, Data>) {
    this.#ports = ports;
    this.#connector = connector;
  }

  async appear(
    action: DeckActionCopy<Card>,
    remembered?: string,
  ): Promise<void> {
    this.disappear(action.id);
    const copy: DialCopy<State, Card> = {
      action,
      reading: { kind: "unread" },
      remembered,
      savedRemembered: remembered,
      failures: 0,
      settledSends: 0,
      card: undefined,
      cancel: undefined,
      cancelQuiet: undefined,
      cancelInterval: undefined,
      fetching: false,
      rendering: Promise.resolve(),
    };
    this.#copies.set(action.id, copy);
    try {
      await action.setFeedbackLayout(this.#connector.layout);
    } catch {
      this.#ports.log({ errorKind: "display" });
    }
    if (!this.#active(copy)) return;
    await this.#refresh(copy);
  }

  disappear(id: ActionId): void {
    const copy = this.#copies.get(id);
    if (copy) {
      copy.cancel?.();
      this.#cancelGatherTimers(copy);
    }
    this.#copies.delete(id);
  }

  turn(id: ActionId, delta: Clicks): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy) return Promise.resolve();
    const shown = shownState(copy.reading);
    if (shown.kind === "unread") return Promise.resolve();
    const turned = this.#connector.turn(shown.state, delta);
    switch (turned.kind) {
      case "unchanged":
        return Promise.resolve();
      case "changed":
        break;
      default:
        return assertNever(turned satisfies never);
    }
    return this.#applyTarget(copy, turned.next, "gathered");
  }

  dialPress(id: ActionId): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy) return Promise.resolve();
    const shown = shownState(copy.reading);
    if (shown.kind === "unread") return Promise.resolve();
    const pressTarget = this.#connector.pressTarget;
    if (pressTarget !== undefined) {
      const pressed = pressTarget(shown.state);
      switch (pressed.kind) {
        case "unchanged":
          return Promise.resolve();
        case "changed":
          return this.#applyTarget(copy, pressed.next, "immediate");
        default:
          return assertNever(pressed satisfies never);
      }
    }
    return this.#connector.press(shown.state);
  }

  async #applyTarget(
    copy: DialCopy<State, Card>,
    next: State,
    mode: "gathered" | "immediate",
  ): Promise<void> {
    if (copy.reading.kind === "unread") return;
    const send = this.#connector.send;
    if (send === undefined) {
      copy.reading = { kind: "read", real: next, send: { kind: "idle" } };
      await this.#render(copy);
      return;
    }
    const startFlush = this.#enqueueSend(copy, next, send, mode);
    await this.#render(copy);
    if (startFlush) void this.#flushSend(copy, send);
  }

  async stripTap(id: ActionId, kind: TapKind): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy) return;
    const shown = shownState(copy.reading);
    if (shown.kind === "unread") return;
    await this.#connector.tap(shown.state, kind);
  }

  #active(copy: DialCopy<State, Card>): boolean {
    return this.#copies.get(copy.action.id) === copy;
  }

  #gatherTiming(): SendGathering | undefined {
    const gathering = this.#connector.sendGathering;
    if (
      gathering === undefined ||
      gathering.sendQuietPeriod === 0 ||
      gathering.sendInterval === 0
    ) {
      return undefined;
    }
    return gathering;
  }

  #cancelGatherTimers(copy: DialCopy<State, Card>): void {
    copy.cancelQuiet?.();
    copy.cancelQuiet = undefined;
    copy.cancelInterval?.();
    copy.cancelInterval = undefined;
  }

  #armGatherTimers(
    copy: DialCopy<State, Card>,
    send: (target: State) => Promise<ConnectorResult<State>>,
    timing: SendGathering,
    resetInterval: boolean,
  ): void {
    copy.cancelQuiet?.();
    copy.cancelQuiet = this.#ports.schedule(
      () => this.#onGatherDue(copy, send),
      timing.sendQuietPeriod,
    );
    if (resetInterval) {
      copy.cancelInterval?.();
      copy.cancelInterval = this.#ports.schedule(
        () => this.#onGatherDue(copy, send),
        timing.sendInterval,
      );
    }
  }

  #onGatherDue(
    copy: DialCopy<State, Card>,
    send: (target: State) => Promise<ConnectorResult<State>>,
  ): Promise<void> {
    if (!this.#active(copy)) return Promise.resolve();
    this.#cancelGatherTimers(copy);
    const current = copy.reading;
    if (current.kind === "unread") return Promise.resolve();
    switch (current.send.kind) {
      case "gathering":
        copy.reading = {
          kind: "read",
          real: current.real,
          send: { kind: "sending", inFlight: current.send.pending },
        };
        void this.#flushSend(copy, send);
        return Promise.resolve();
      case "queued-gathering":
        copy.reading = {
          kind: "read",
          real: current.real,
          send: {
            kind: "queued-ready",
            inFlight: current.send.inFlight,
            queued: current.send.queued,
          },
        };
        return Promise.resolve();
      case "idle":
      case "sending":
      case "queued-ready":
        return Promise.resolve();
      default:
        return assertNever(current.send satisfies never);
    }
  }

  #enqueueSend(
    copy: DialCopy<State, Card>,
    next: State,
    sendFn: (target: State) => Promise<ConnectorResult<State>>,
    mode: "gathered" | "immediate",
  ): boolean {
    if (copy.reading.kind === "unread") return false;
    const timing = mode === "immediate" ? undefined : this.#gatherTiming();
    const effect =
      timing === undefined
        ? nextSendOnImmediateTurn(copy.reading.send, next)
        : nextSendOnGatheredTurn(copy.reading.send, next);
    copy.reading = {
      kind: "read",
      real: copy.reading.real,
      send: effect.send,
    };
    switch (effect.kind) {
      case "start-send":
        this.#cancelGatherTimers(copy);
        return true;
      case "arm-gather":
        if (timing !== undefined) {
          this.#armGatherTimers(copy, sendFn, timing, effect.resetInterval);
        }
        return false;
      case "keep":
        if (effect.cancelTimers) this.#cancelGatherTimers(copy);
        return false;
      default:
        return assertNever(effect satisfies never);
    }
  }

  async #readBack(copy: DialCopy<State, Card>): Promise<void> {
    if (!this.#active(copy)) return;
    const settledSendsBeforeRead = copy.settledSends;
    const result = await this.#connector.fetch();
    if (!this.#active(copy)) return;
    if (copy.settledSends === settledSendsBeforeRead) {
      this.#applyRead(copy, result);
    }
    await this.#render(copy);
  }

  async #handleLandedSend(
    copy: DialCopy<State, Card>,
    data: State,
  ): Promise<boolean> {
    const latest = copy.reading;
    if (latest.kind === "unread") return false;
    copy.settledSends += 1;
    switch (latest.send.kind) {
      case "sending":
        copy.reading = { kind: "read", real: data, send: { kind: "idle" } };
        await this.#render(copy);
        await this.#readBack(copy);
        return false;
      case "queued-gathering":
        copy.reading = {
          kind: "read",
          real: data,
          send: { kind: "gathering", pending: latest.send.queued },
        };
        await this.#render(copy);
        await this.#readBack(copy);
        return false;
      case "queued-ready": {
        copy.reading = { kind: "read", real: data, send: latest.send };
        await this.#render(copy);
        await this.#readBack(copy);
        if (!this.#active(copy)) return false;
        const after = copy.reading;
        if (after.kind !== "read" || after.send.kind !== "queued-ready") {
          return false;
        }
        copy.reading = {
          kind: "read",
          real: after.real,
          send: { kind: "sending", inFlight: after.send.queued },
        };
        await this.#render(copy);
        return true;
      }
      case "idle":
      case "gathering":
        return false;
      default:
        return assertNever(latest.send satisfies never);
    }
  }

  async #flushSend(
    copy: DialCopy<State, Card>,
    send: (target: State) => Promise<ConnectorResult<State>>,
  ): Promise<void> {
    while (this.#active(copy)) {
      const current = copy.reading;
      if (current.kind === "unread" || current.send.kind === "idle" || current.send.kind === "gathering") {
        return;
      }
      const result = await send(current.send.inFlight);
      if (!this.#active(copy)) return;
      const latest = copy.reading;
      if (latest.kind === "unread") return;
      if (!result.ok) {
        this.#cancelGatherTimers(copy);
        this.#ports.log({ errorKind: result.kind });
        copy.settledSends += 1;
        copy.reading = {
          kind: "read",
          real: latest.real,
          send: { kind: "idle" },
        };
        await this.#render(copy);
        await this.#readBack(copy);
        return;
      }
      const shouldContinue = await this.#handleLandedSend(copy, result.data);
      if (!shouldContinue) return;
    }
  }

  async #refresh(copy: DialCopy<State, Card>): Promise<void> {
    if (!this.#active(copy) || copy.fetching) return;
    copy.fetching = true;
    const settledSendsBeforeRead = copy.settledSends;
    let result: ConnectorResult<Data>;
    try {
      result = await this.#connector.fetch();
    } finally {
      copy.fetching = false;
    }
    if (!this.#active(copy)) return;
    if (copy.settledSends === settledSendsBeforeRead) {
      this.#applyRead(copy, result);
    }
    await this.#render(copy);
    if (this.#active(copy)) {
      copy.cancel = this.#ports.schedule(
        () => this.#refresh(copy),
        refreshMilliseconds,
      );
    }
  }

  #applyRead(copy: DialCopy<State, Card>, result: ConnectorResult<Data>): void {
    if (!result.ok) {
      copy.failures += 1;
      this.#connector.onReadFailure?.(result.kind);
      return;
    }
    const current: DialCopyState<State> =
      copy.reading.kind === "unread"
        ? { kind: "unread" }
        : { kind: "read", state: copy.reading.real };
    const merged = this.#connector.merge(current, result.data, copy.remembered);
    const send: SendProgress<State> =
      copy.reading.kind === "read" ? copy.reading.send : { kind: "idle" };
    copy.reading = { kind: "read", real: merged, send };
    copy.failures = 0;
    this.#connector.onRead?.(result.data);
  }

  #render(copy: DialCopy<State, Card>): Promise<void> {
    const nextRender = copy.rendering.then(async () => {
      if (!this.#active(copy)) return;
      const shown = shownState(copy.reading);
      const freshness: CardFreshness =
        copy.failures >= staleFailureThreshold ? "stale" : "fresh";
      const card = this.#connector.card(shown, copy.remembered, freshness);
      const encoded = JSON.stringify(card);
      const nextRemembered =
        shown.kind === "unread"
          ? undefined
          : this.#connector.remember(shown.state);
      if (copy.card !== encoded) {
        try {
          await copy.action.setFeedback(card);
        } catch {
          this.#ports.log({ errorKind: "display" });
          return;
        }
        if (!this.#active(copy)) return;
        copy.card = encoded;
      }
      if (
        nextRemembered !== undefined &&
        copy.savedRemembered !== nextRemembered
      ) {
        try {
          await copy.action.saveRemembered(nextRemembered);
        } catch {
          this.#ports.log({ errorKind: "display" });
          return;
        }
        if (!this.#active(copy)) return;
        copy.savedRemembered = nextRemembered;
      }
    });
    copy.rendering = nextRender.catch(() => {});
    return nextRender;
  }
}
