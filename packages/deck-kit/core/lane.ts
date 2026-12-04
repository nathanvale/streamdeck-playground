import type { ConnectorId, Milliseconds } from "../contract/brands.ts";
import type {
  Connector,
  ConnectorResult,
  ReadMode,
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
type PollRead<Shared> = Extract<ReadMode<Shared>, { kind: "poll" }>;

const rejectedRead: ConnectorResult<never> = {
  ok: false,
  kind: "unreachable",
  trace: { kind: "noAnswer", why: "rejected" },
};

export class Lane<Shared> implements LaneBase {
  readonly connector: Connector<Shared>;
  reading: SharedReading<Shared> = { kind: "unread" };
  readonly #poll: PollRead<Shared>;
  readonly #ports: DeckCorePorts;
  readonly #timing: DeckTiming;
  readonly #members = new Set<LaneMember>();
  #failures = 0;
  #generation = 0;
  #running = false;
  #cancel: (() => void) | undefined;
  #inflight: Promise<void> | undefined;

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
    this.#generation += 1;
    this.#cancel?.();
    this.#cancel = undefined;
  }

  #start(): void {
    this.#running = true;
    this.#generation += 1;
    this.#failures = 0;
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

  async #read(generation: number): Promise<void> {
    const startedAt = this.#ports.now();
    const result = await this.#fetch();
    if (!this.#current(generation)) return;
    this.#settle(result, elapsed(startedAt, this.#ports.now()));
    await Promise.all([...this.#members].map((member) => member.redraw()));
  }

  #settle(result: ConnectorResult<Shared>, took: Milliseconds): void {
    const id: ConnectorId = this.connector.id;
    const before = this.reading;
    if (result.ok) {
      this.#failures = 0;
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
      errorKind: result.kind,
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
