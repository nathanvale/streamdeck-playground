import { connectorId, milliseconds, valueOrThrow } from "../contract/brands.ts";
import type {
  CallTrace,
  Connector,
  ConnectorErrorKind,
  ConnectorResult,
} from "../contract/connector.ts";

export type FakeAnswer<Shared> = ConnectorResult<Shared> | "rejects";

type Waiting<Shared> = {
  readonly settle: (answer: FakeAnswer<Shared>) => void;
};

export type FakeConnector<Shared> = {
  readonly connector: Connector<Shared>;
  readonly answer: (...answers: ReadonlyArray<FakeAnswer<Shared>>) => void;
  readonly land: (data: Shared) => void;
  readonly fail: (kind: ConnectorErrorKind, trace: CallTrace) => void;
  readonly reject: () => void;
  readonly fetches: () => number;
  readonly waiting: () => number;
};

export function fakeConnector<Shared>(options: {
  readonly id: string;
  readonly every: number;
}): FakeConnector<Shared> {
  const scripted: Array<FakeAnswer<Shared>> = [];
  const waiting: Array<Waiting<Shared>> = [];
  let fetched = 0;

  function resolveWith(
    answer: FakeAnswer<Shared>,
  ): Promise<ConnectorResult<Shared>> {
    return answer === "rejects"
      ? Promise.reject(new Error("The fake Connector rejects."))
      : Promise.resolve(answer);
  }

  function fetch(): Promise<ConnectorResult<Shared>> {
    fetched += 1;
    const next = scripted.shift();
    if (next !== undefined) return resolveWith(next);
    return new Promise<ConnectorResult<Shared>>((resolve, reject) => {
      waiting.push({
        settle: (answer) => {
          if (answer === "rejects")
            reject(new Error("The fake Connector rejects."));
          else resolve(answer);
        },
      });
    });
  }

  function settleOldest(answer: FakeAnswer<Shared>): void {
    const oldest = waiting.shift();
    if (oldest === undefined)
      throw new Error("The fake Connector has no read waiting to settle.");
    oldest.settle(answer);
  }

  return {
    connector: {
      id: valueOrThrow(connectorId(options.id)),
      read: {
        kind: "poll",
        fetch,
        every: valueOrThrow(milliseconds(options.every)),
      },
      write: { kind: "readOnly" },
      linger: valueOrThrow(milliseconds(0)),
    },
    answer: (...answers) => {
      scripted.push(...answers);
    },
    land: (data) => {
      settleOldest({ ok: true, data });
    },
    fail: (kind, trace) => {
      settleOldest({ ok: false, kind, trace });
    },
    reject: () => {
      settleOldest("rejects");
    },
    fetches: () => fetched,
    waiting: () => waiting.length,
  };
}
