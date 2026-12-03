type DialEngineLog = { errorKind: "display" };

type DialEnginePorts = {
  log: (event: DialEngineLog) => void;
  schedule: (callback: () => Promise<void>, milliseconds: number) => () => void;
};

export type DeckActionCopy<Card> = {
  id: string;
  setFeedbackLayout: (layout: string) => Promise<void>;
  setFeedback: (card: Card) => Promise<void>;
  saveRemembered: (value: string) => Promise<void>;
};

export type Connector<State, Card, Data = State> = {
  layout: string;
  fetch(): Promise<Data>;
  merge(
    current: State | undefined,
    data: Data,
    remembered: string | undefined,
  ): State;
  onRead?(data: Data): void;
  onReadFailure?(): void;
  turn(state: State, clicks: number): State | undefined;
  press(state: State): Promise<void>;
  tap(state: State, longTouch: boolean): Promise<void>;
  card(
    state: State | undefined,
    remembered: string | undefined,
    stale: boolean,
  ): Card;
  remember(state: State): string | undefined;
};

const refreshMilliseconds = 60000;
const staleFailureThreshold = 2;

type DialCopy<State, Card> = {
  action: DeckActionCopy<Card>;
  state: State | undefined;
  remembered: string | undefined;
  savedRemembered: string | undefined;
  failures: number;
  card: string | undefined;
  cancel: (() => void) | undefined;
  reading: boolean;
  rendering: Promise<void>;
};

export class DialEngine<State, Card, Data = State> {
  readonly #ports: DialEnginePorts;
  readonly #connector: Connector<State, Card, Data>;
  readonly #copies = new Map<string, DialCopy<State, Card>>();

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
      state: undefined,
      remembered,
      savedRemembered: remembered,
      failures: 0,
      card: undefined,
      cancel: undefined,
      reading: false,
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

  disappear(id: string): void {
    this.#copies.get(id)?.cancel?.();
    this.#copies.delete(id);
  }

  async turn(id: string, clicks: number): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy || copy.state === undefined || !Number.isSafeInteger(clicks))
      return;
    const next = this.#connector.turn(copy.state, clicks);
    if (next === undefined) return;
    copy.state = next;
    await this.#render(copy);
  }

  async dialPress(id: string): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy || copy.state === undefined) return;
    await this.#connector.press(copy.state);
  }

  async stripTap(id: string, longTouch: boolean): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy || copy.state === undefined) return;
    await this.#connector.tap(copy.state, longTouch);
  }

  #active(copy: DialCopy<State, Card>): boolean {
    return this.#copies.get(copy.action.id) === copy;
  }

  async #refresh(copy: DialCopy<State, Card>): Promise<void> {
    if (!this.#active(copy) || copy.reading) return;
    copy.reading = true;
    try {
      const data = await this.#connector.fetch();
      if (!this.#active(copy)) return;
      copy.state = this.#connector.merge(copy.state, data, copy.remembered);
      copy.failures = 0;
      this.#connector.onRead?.(data);
    } catch {
      if (!this.#active(copy)) return;
      copy.failures += 1;
      this.#connector.onReadFailure?.();
    } finally {
      copy.reading = false;
    }
    await this.#render(copy);
    if (this.#active(copy)) {
      copy.cancel = this.#ports.schedule(
        () => this.#refresh(copy),
        refreshMilliseconds,
      );
    }
  }

  #render(copy: DialCopy<State, Card>): Promise<void> {
    copy.rendering = copy.rendering
      .then(async () => {
        if (!this.#active(copy)) return;
        const card = this.#connector.card(
          copy.state,
          copy.remembered,
          copy.failures >= staleFailureThreshold,
        );
        const encoded = JSON.stringify(card);
        const nextRemembered =
          copy.state === undefined
            ? undefined
            : this.#connector.remember(copy.state);
        if (copy.card !== encoded) {
          await copy.action.setFeedback(card);
          if (!this.#active(copy)) return;
          copy.card = encoded;
        }
        if (
          nextRemembered !== undefined &&
          copy.savedRemembered !== nextRemembered
        ) {
          await copy.action.saveRemembered(nextRemembered);
          if (!this.#active(copy)) return;
          copy.savedRemembered = nextRemembered;
        }
      })
      .catch(() => {
        this.#ports.log({ errorKind: "display" });
      });
    return copy.rendering;
  }
}
