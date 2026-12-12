import type {
  ConnectorId,
  ControlId,
  Milliseconds,
} from "../contract/brands.ts";
import type {
  Connector,
  ConnectorResult,
  ReadMode,
  SendOutcome,
} from "../contract/connector.ts";
import type { DeckCorePorts, DeckTiming } from "../contract/deck-core.ts";
import type { SharedReading } from "../contract/recipes.ts";
import { elapsed } from "./measure.ts";
import { watchRefusal } from "./refusals.ts";

export type LaneMember = { readonly redraw: () => Promise<void> };
export type LaneBase = {
  readonly connector: object;
  readonly halt: () => void;
};
type SendRequest<Shared> = {
  readonly target: Shared;
  readonly control: ControlId;
  readonly warn: () => Promise<void>;
};
type PollRead<Shared> = Extract<ReadMode<Shared>, { kind: "poll" }>;

const rejectedRead: ConnectorResult<never> = {
  ok: false,
  kind: "unreachable",
  trace: { kind: "noAnswer", why: "rejected" },
};

const rejectedSend: SendOutcome<never> = {
  kind: "unknown",
  trace: { kind: "noAnswer", why: "rejected" },
};

export class Lane<Shared> implements LaneBase {
  readonly connector: Connector<Shared>;
  reading: SharedReading<Shared> = { kind: "unread" };
  readonly #poll: PollRead<Shared>;
  readonly #ports: DeckCorePorts;
  readonly #timing: DeckTiming;
  readonly #members = new Set<LaneMember>();
  #realState: Shared | undefined;
  #failures = 0;
  #generation = 0;
  #sendEpoch = 0;
  #running = false;
  #sending = false;
  #readPending = false;
  #queued: SendRequest<Shared> | undefined;
  #cancel: (() => void) | undefined;
  #inflight: Promise<void> | undefined;
  #inFlightSend: Promise<void> | undefined;

  constructor(
    connector: Connector<Shared>,
    ports: DeckCorePorts,
    timing: DeckTiming,
  ) {
    if (connector.read.kind !== "poll") throw new Error(watchRefusal);
    this.connector = connector;
    this.#poll = connector.read;
    this.#ports = ports;
    this.#timing = timing;
  }

  join(member: LaneMember): Promise<void> {
    this.#members.add(member);
    if (!this.#running) this.#start();
    return this.#inflight ?? Promise.resolve();
  }

  leave(member: LaneMember): void {
    this.#members.delete(member);
    if (this.#members.size === 0) this.halt();
  }

  halt(): void {
    this.#running = false;
    this.#sending = false;
    this.#queued = undefined;
    this.#readPending = false;
    this.#generation += 1;
    this.#cancel?.();
    this.#cancel = undefined;
  }

  async send(request: SendRequest<Shared>): Promise<void> {
    if (this.connector.write.kind === "readOnly") {
      await request.warn();
      return;
    }
    if (!this.#running) return;
    this.#sendEpoch += 1;
    this.reading =
      this.reading.kind === "read"
        ? { ...this.reading, state: request.target }
        : { kind: "read", state: request.target, freshness: "fresh" };
    if (this.#sending) {
      this.#queued = request;
      await this.#redrawAll();
      return;
    }
    this.#sending = true;
    const generation = this.#generation;
    const draining = this.#drainSend(request, generation);
    await this.#redrawAll();
    void draining;
  }

  #start(): void {
    this.#running = true;
    this.#generation += 1;
    this.#readPending = false;
    this.#failures = 0;
    this.#realState = undefined;
    this.reading = { kind: "unread" };
    const run = this.#cycle(this.#generation);
    this.#inflight = run;
    const clear = (): void => {
      if (this.#inflight === run) this.#inflight = undefined;
    };
    run.then(clear, clear);
  }

  #current(generation: number): boolean {
    return this.#running && this.#generation === generation;
  }

  async #redrawAll(): Promise<void> {
    await Promise.all([...this.#members].map((member) => member.redraw()));
  }

  async #cycle(generation: number): Promise<void> {
    try {
      await this.#read(generation);
    } finally {
      if (this.#current(generation))
        this.#cancel = this.#ports.schedule(
          () => this.#scheduled(generation),
          this.#poll.every,
        );
    }
  }

  async #scheduled(generation: number): Promise<void> {
    try {
      await this.#cycle(generation);
    } catch {
      this.#ports.log({ kind: "caught", where: "schedule" });
    }
  }

  async #fetch(): Promise<ConnectorResult<Shared>> {
    try {
      return await this.#poll.fetch();
    } catch {
      return rejectedRead;
    }
  }

  async #callSend(target: Shared): Promise<SendOutcome<Shared>> {
    if (this.connector.write.kind === "readOnly") return rejectedSend;
    try {
      return await this.connector.write.send(target);
    } catch {
      return rejectedSend;
    }
  }

  async #runSend(target: Shared): Promise<SendOutcome<Shared>> {
    const call = this.#callSend(target);
    const settled = call.then(
      () => undefined,
      () => undefined,
    );
    this.#inFlightSend = settled;
    try {
      return await call;
    } finally {
      if (this.#inFlightSend === settled) this.#inFlightSend = undefined;
    }
  }

  async #awaitInFlightSend(generation: number): Promise<boolean> {
    while (this.#inFlightSend !== undefined) {
      await this.#inFlightSend;
      if (!this.#current(generation)) return false;
    }
    return true;
  }

  #takeQueued(fallback: SendRequest<Shared>): SendRequest<Shared> {
    const queued = this.#queued;
    this.#queued = undefined;
    return queued ?? fallback;
  }

  #nextFromStep(
    next: SendRequest<Shared> | undefined,
  ): SendRequest<Shared> | undefined {
    if (next !== undefined) return next;
    if (this.#queued !== undefined) {
      const queued = this.#queued;
      this.#queued = undefined;
      return queued;
    }
    return undefined;
  }

  async #drainSend(
    initial: SendRequest<Shared>,
    generation: number,
  ): Promise<void> {
    let current: SendRequest<Shared> | undefined = initial;
    try {
      while (current !== undefined && this.#current(generation)) {
        if (!(await this.#awaitInFlightSend(generation))) return;
        const active = this.#takeQueued(current);
        current = undefined;
        const startedAt = this.#ports.now();
        const outcome = await this.#runSend(active.target);
        if (!this.#current(generation)) return;
        const took = elapsed(startedAt, this.#ports.now());
        this.#sendEpoch += 1;
        const next = await this.#settleSend(active, outcome, took);
        if (!this.#current(generation)) return;
        current = this.#nextFromStep(next);
      }
    } finally {
      if (this.#generation === generation) this.#sending = false;
    }
    if (this.#readPending && this.#current(generation))
      await this.#read(generation);
  }

  async #settleSend(
    active: SendRequest<Shared>,
    outcome: SendOutcome<Shared>,
    took: Milliseconds,
  ): Promise<SendRequest<Shared> | undefined> {
    const id: ConnectorId = this.connector.id;
    switch (outcome.kind) {
      case "landed": {
        this.#readPending = false;
        this.#ports.log({
          kind: "sendLanded",
          connector: id,
          control: active.control,
          took,
        });
        this.#realState = outcome.state;
        const queued = this.#queued;
        this.#queued = undefined;
        if (queued !== undefined) return queued;
        const before = this.reading;
        this.#failures = 0;
        this.reading = {
          kind: "read",
          state: outcome.state,
          freshness: "fresh",
        };
        if (
          before.kind === "failing" ||
          (before.kind === "read" && before.freshness === "stale")
        )
          this.#ports.log({ kind: "wentFresh", connector: id });
        await this.#redrawAll();
        return undefined;
      }
      case "refused": {
        this.#ports.log({
          kind: "sendRefused",
          connector: id,
          control: active.control,
          took,
          failureKind: outcome.failureKind,
          trace: outcome.trace,
        });
        this.#queued = undefined;
        this.#restoreRealState();
        await this.#redrawAll();
        await active.warn();
        return undefined;
      }
      case "unknown": {
        this.#readPending = true;
        this.#ports.log({
          kind: "sendUnknown",
          connector: id,
          control: active.control,
          took,
          trace: outcome.trace,
        });
        this.#queued = undefined;
        this.#restoreRealState();
        await this.#redrawAll();
        return undefined;
      }
      default:
        return outcome satisfies never;
    }
  }

  #restoreRealState(): void {
    if (this.#realState === undefined) return;
    const freshness =
      this.reading.kind === "read" ? this.reading.freshness : "fresh";
    this.reading = { kind: "read", state: this.#realState, freshness };
  }

  async #read(generation: number): Promise<void> {
    const epoch = this.#sendEpoch;
    const startedAt = this.#ports.now();
    const result = await this.#fetch();
    if (!this.#current(generation)) return;
    if (this.#sending || epoch !== this.#sendEpoch) return;
    this.#settle(result, elapsed(startedAt, this.#ports.now()));
    await this.#redrawAll();
  }

  #settle(result: ConnectorResult<Shared>, took: Milliseconds): void {
    this.#readPending = false;
    const id: ConnectorId = this.connector.id;
    const before = this.reading;
    if (result.ok) {
      this.#failures = 0;
      this.#realState = result.data;
      this.reading = { kind: "read", state: result.data, freshness: "fresh" };
      this.#ports.log({ kind: "readLanded", connector: id, took });
      if (
        before.kind === "failing" ||
        (before.kind === "read" && before.freshness === "stale")
      )
        this.#ports.log({ kind: "wentFresh", connector: id });
      return;
    }
    this.#failures += 1;
    this.#ports.log({
      kind: "readFailed",
      connector: id,
      took,
      failureKind: result.kind,
      trace: result.trace,
    });
    if (this.#failures < this.#timing.staleAfterFailures) return;
    if (before.kind === "read" && before.freshness === "fresh") {
      this.reading = { ...before, freshness: "stale" };
      this.#ports.log({ kind: "wentStale", connector: id });
    } else if (before.kind === "unread") {
      this.reading = { kind: "failing" };
      this.#ports.log({ kind: "wentStale", connector: id });
    }
  }
}

function ownsConnector<Shared>(
  lane: LaneBase,
  connector: Connector<Shared>,
): lane is Lane<Shared> {
  return lane.connector === connector;
}

export function sharedLane<Shared>(
  lanes: Map<ConnectorId, LaneBase>,
  connector: Connector<Shared>,
  ports: DeckCorePorts,
  timing: DeckTiming,
): Lane<Shared> {
  const found = lanes.get(connector.id);
  if (found !== undefined && ownsConnector(found, connector)) return found;
  const lane = new Lane(connector, ports, timing);
  lanes.set(connector.id, lane);
  return lane;
}
