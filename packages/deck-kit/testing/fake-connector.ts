import { connectorId, milliseconds, valueOrThrow } from "../contract/brands.ts";
import type {
  CallTrace,
  Connector,
  ConnectorFailureKind,
  ConnectorResult,
  SendOutcome,
} from "../contract/connector.ts";

export type FakeAnswer<Shared> = ConnectorResult<Shared> | "rejects";
type FakeSendAnswer<Shared> = SendOutcome<Shared> | "rejects";

type Waiting<Shared> = {
  readonly settle: (answer: FakeAnswer<Shared>) => void;
};

type WaitingSend<Shared> = {
  readonly settle: (answer: FakeSendAnswer<Shared>) => void;
};

export type FakeConnector<Shared> = {
  readonly connector: Connector<Shared>;
  readonly answer: (...answers: ReadonlyArray<FakeAnswer<Shared>>) => void;
  readonly land: (data: Shared) => void;
  readonly fail: (kind: ConnectorFailureKind, trace: CallTrace) => void;
  readonly reject: () => void;
  readonly fetches: () => number;
  readonly waiting: () => number;
  readonly sent: Array<Shared>;
  readonly answerSend: (
    ...answers: ReadonlyArray<FakeSendAnswer<Shared>>
  ) => void;
  readonly landSend: (state: Shared) => void;
  readonly refuseSend: (
    failureKind: ConnectorFailureKind,
    trace: CallTrace,
  ) => void;
  readonly unknownSend: (trace: CallTrace) => void;
  readonly rejectSend: () => void;
  readonly waitingSends: () => number;
  readonly maxInFlightSends: () => number;
};

export function fakeConnector<Shared>(options: {
  readonly id: string;
  readonly every: number;
  readonly sends?: boolean;
}): FakeConnector<Shared> {
  const scripted: Array<FakeAnswer<Shared>> = [];
  const waiting: Array<Waiting<Shared>> = [];
  const scriptedSends: Array<FakeSendAnswer<Shared>> = [];
  const waitingSendsList: Array<WaitingSend<Shared>> = [];
  const sent: Array<Shared> = [];
  let fetched = 0;
  let inFlightSends = 0;
  let peakInFlightSends = 0;

  function resolveWith(
    answer: FakeAnswer<Shared>,
  ): Promise<ConnectorResult<Shared>> {
    return answer === "rejects"
      ? Promise.reject(new Error("The fake Connector rejects."))
      : Promise.resolve(answer);
  }

  function resolveSendWith(
    answer: FakeSendAnswer<Shared>,
  ): Promise<SendOutcome<Shared>> {
    return answer === "rejects"
      ? Promise.reject(new Error("The fake Connector send rejects."))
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

  function send(target: Shared): Promise<SendOutcome<Shared>> {
    sent.push(target);
    inFlightSends += 1;
    if (inFlightSends > peakInFlightSends) peakInFlightSends = inFlightSends;
    const next = scriptedSends.shift();
    if (next !== undefined) {
      inFlightSends -= 1;
      return resolveSendWith(next);
    }
    return new Promise<SendOutcome<Shared>>((resolve, reject) => {
      waitingSendsList.push({
        settle: (answer) => {
          inFlightSends -= 1;
          if (answer === "rejects")
            reject(new Error("The fake Connector send rejects."));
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

  function settleOldestSend(answer: FakeSendAnswer<Shared>): void {
    const oldest = waitingSendsList.shift();
    if (oldest === undefined)
      throw new Error("The fake Connector has no send waiting to settle.");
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
      write:
        options.sends === true ? { kind: "sends", send } : { kind: "readOnly" },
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
    sent,
    answerSend: (...answers) => {
      scriptedSends.push(...answers);
    },
    landSend: (state) => {
      settleOldestSend({ kind: "landed", state });
    },
    refuseSend: (failureKind, trace) => {
      settleOldestSend({ kind: "refused", failureKind, trace });
    },
    unknownSend: (trace) => {
      settleOldestSend({ kind: "unknown", trace });
    },
    rejectSend: () => {
      settleOldestSend("rejects");
    },
    waitingSends: () => waitingSendsList.length,
    maxInFlightSends: () => peakInFlightSends,
  };
}
