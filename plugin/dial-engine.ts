import { milliseconds } from "./brands.ts";
import type { ActionId, Clicks, Milliseconds } from "./brands.ts";

export type ConnectorErrorKind =
  | "feed"
  | "setting"
  | "token"
  | "unreachable"
  | "refused";

export type ConnectorResult<Value> =
  | { readonly ok: true; readonly data: Value }
  | { readonly ok: false; readonly kind: ConnectorErrorKind };

export type DialEngineLog = {
  readonly errorKind: "display" | ConnectorErrorKind;
};

export type TapKind = "short" | "long";
export type CardFreshness = "fresh" | "stale";

export type DialCopyState<State> =
  | { readonly kind: "unread" }
  | { readonly kind: "read"; readonly state: State };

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
  readonly send?: (target: State) => Promise<ConnectorResult<State>>;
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

type SendProgress<State> =
  | { readonly kind: "idle" }
  | { readonly kind: "sending"; readonly inFlight: State }
  | {
      readonly kind: "queued";
      readonly inFlight: State;
      readonly queued: State;
    };

type CopyReading<State> =
  | { readonly kind: "unread" }
  | {
      readonly kind: "read";
      readonly real: State;
      readonly send: SendProgress<State>;
    };

type DialCopy<State, Card> = {
  readonly action: DeckActionCopy<Card>;
  reading: CopyReading<State>;
  readonly remembered: string | undefined;
  savedRemembered: string | undefined;
  failures: number;
  landedSends: number;
  card: string | undefined;
  cancel: (() => void) | undefined;
  fetching: boolean;
  rendering: Promise<void>;
};

function assertNever(value: never): never {
  throw new Error(`unexpected-variant:${String(value)}`);
}

function shownState<State>(reading: CopyReading<State>): DialCopyState<State> {
  switch (reading.kind) {
    case "unread":
      return { kind: "unread" };
    case "read":
      switch (reading.send.kind) {
        case "idle":
          return { kind: "read", state: reading.real };
        case "sending":
          return { kind: "read", state: reading.send.inFlight };
        case "queued":
          return { kind: "read", state: reading.send.queued };
        default:
          return assertNever(reading.send satisfies never);
      }
    default:
      return assertNever(reading satisfies never);
  }
}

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
      landedSends: 0,
      card: undefined,
      cancel: undefined,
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
    this.#copies.get(id)?.cancel?.();
    this.#copies.delete(id);
  }

  async turn(id: ActionId, delta: Clicks): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy) return;
    const shown = shownState(copy.reading);
    if (shown.kind === "unread") return;
    const turned = this.#connector.turn(shown.state, delta);
    switch (turned.kind) {
      case "unchanged":
        return;
      case "changed":
        break;
      default:
        return assertNever(turned satisfies never);
    }
    if (copy.reading.kind === "unread") return;
    const send = this.#connector.send;
    if (send === undefined) {
      copy.reading = {
        kind: "read",
        real: turned.next,
        send: { kind: "idle" },
      };
      await this.#render(copy);
      return;
    }
    const startFlush = this.#enqueueSend(copy, turned.next);
    await this.#render(copy);
    if (startFlush) void this.#flushSend(copy, send);
  }

  async dialPress(id: ActionId): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy) return;
    const shown = shownState(copy.reading);
    if (shown.kind === "unread") return;
    await this.#connector.press(shown.state);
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

  #enqueueSend(copy: DialCopy<State, Card>, next: State): boolean {
    if (copy.reading.kind === "unread") return false;
    switch (copy.reading.send.kind) {
      case "idle":
        copy.reading = {
          kind: "read",
          real: copy.reading.real,
          send: { kind: "sending", inFlight: next },
        };
        return true;
      case "sending":
        copy.reading = {
          kind: "read",
          real: copy.reading.real,
          send: {
            kind: "queued",
            inFlight: copy.reading.send.inFlight,
            queued: next,
          },
        };
        return false;
      case "queued":
        copy.reading = {
          kind: "read",
          real: copy.reading.real,
          send: {
            kind: "queued",
            inFlight: copy.reading.send.inFlight,
            queued: next,
          },
        };
        return false;
      default:
        return assertNever(copy.reading.send satisfies never);
    }
  }

  async #flushSend(
    copy: DialCopy<State, Card>,
    send: (target: State) => Promise<ConnectorResult<State>>,
  ): Promise<void> {
    while (this.#active(copy)) {
      const current = copy.reading;
      if (current.kind === "unread" || current.send.kind === "idle") return;
      const target = current.send.inFlight;
      const result = await send(target);
      if (!this.#active(copy)) return;
      const latest = copy.reading;
      if (latest.kind === "unread") return;
      if (!result.ok) {
        this.#ports.log({ errorKind: result.kind });
        copy.reading = {
          kind: "read",
          real: latest.real,
          send: { kind: "idle" },
        };
        await this.#render(copy);
        return;
      }
      copy.landedSends += 1;
      switch (latest.send.kind) {
        case "sending":
          copy.reading = {
            kind: "read",
            real: result.data,
            send: { kind: "idle" },
          };
          await this.#render(copy);
          return;
        case "queued":
          copy.reading = {
            kind: "read",
            real: result.data,
            send: { kind: "sending", inFlight: latest.send.queued },
          };
          await this.#render(copy);
          break;
        case "idle":
          return;
        default:
          return assertNever(latest.send satisfies never);
      }
    }
  }

  async #refresh(copy: DialCopy<State, Card>): Promise<void> {
    if (!this.#active(copy) || copy.fetching) return;
    copy.fetching = true;
    const landedSendsBeforeRead = copy.landedSends;
    let result: ConnectorResult<Data>;
    try {
      result = await this.#connector.fetch();
    } finally {
      copy.fetching = false;
    }
    if (!this.#active(copy)) return;
    if (copy.landedSends === landedSendsBeforeRead) {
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
