export type DialCopyState<State> =
  | { readonly kind: "unread" }
  | { readonly kind: "read"; readonly state: State };

export type SendProgress<State> =
  | { readonly kind: "idle" }
  | { readonly kind: "gathering"; readonly pending: State }
  | { readonly kind: "sending"; readonly inFlight: State }
  | {
      readonly kind: "queued-gathering";
      readonly inFlight: State;
      readonly queued: State;
    }
  | {
      readonly kind: "queued-ready";
      readonly inFlight: State;
      readonly queued: State;
    };

export type CopyReading<State> =
  | { readonly kind: "unread" }
  | {
      readonly kind: "read";
      readonly real: State;
      readonly send: SendProgress<State>;
    };

type EnqueueEffect<State> =
  | { readonly kind: "start-send"; readonly send: SendProgress<State> }
  | {
      readonly kind: "arm-gather";
      readonly send: SendProgress<State>;
      readonly resetInterval: boolean;
    }
  | {
      readonly kind: "keep";
      readonly send: SendProgress<State>;
      readonly cancelTimers: boolean;
    };

export function assertNever(value: never): never {
  throw new Error(`unexpected-variant:${String(value)}`);
}

export function shownState<State>(
  reading: CopyReading<State>,
): DialCopyState<State> {
  switch (reading.kind) {
    case "unread":
      return { kind: "unread" };
    case "read":
      switch (reading.send.kind) {
        case "idle":
          return { kind: "read", state: reading.real };
        case "gathering":
          return { kind: "read", state: reading.send.pending };
        case "sending":
          return { kind: "read", state: reading.send.inFlight };
        case "queued-gathering":
        case "queued-ready":
          return { kind: "read", state: reading.send.queued };
        default:
          return assertNever(reading.send satisfies never);
      }
    default:
      return assertNever(reading satisfies never);
  }
}

export function nextSendOnImmediateTurn<State>(
  current: SendProgress<State>,
  next: State,
): EnqueueEffect<State> {
  switch (current.kind) {
    case "idle":
    case "gathering":
      return { kind: "start-send", send: { kind: "sending", inFlight: next } };
    case "sending":
    case "queued-gathering":
    case "queued-ready":
      return {
        kind: "keep",
        send: {
          kind: "queued-ready",
          inFlight: current.inFlight,
          queued: next,
        },
        cancelTimers: true,
      };
    default:
      return assertNever(current satisfies never);
  }
}

export function nextSendOnGatheredTurn<State>(
  current: SendProgress<State>,
  next: State,
): EnqueueEffect<State> {
  switch (current.kind) {
    case "idle":
      return {
        kind: "arm-gather",
        send: { kind: "gathering", pending: next },
        resetInterval: true,
      };
    case "gathering":
      return {
        kind: "arm-gather",
        send: { kind: "gathering", pending: next },
        resetInterval: false,
      };
    case "sending":
      return {
        kind: "arm-gather",
        send: {
          kind: "queued-gathering",
          inFlight: current.inFlight,
          queued: next,
        },
        resetInterval: true,
      };
    case "queued-gathering":
      return {
        kind: "arm-gather",
        send: {
          kind: "queued-gathering",
          inFlight: current.inFlight,
          queued: next,
        },
        resetInterval: false,
      };
    case "queued-ready":
      return {
        kind: "keep",
        send: {
          kind: "queued-ready",
          inFlight: current.inFlight,
          queued: next,
        },
        cancelTimers: false,
      };
    default:
      return assertNever(current satisfies never);
  }
}

type GatherDueEffect<State> =
  | { readonly kind: "noop" }
  | { readonly kind: "flush"; readonly send: SendProgress<State> }
  | { readonly kind: "queue"; readonly send: SendProgress<State> };

export function nextSendOnGatherDue<State>(
  current: SendProgress<State>,
): GatherDueEffect<State> {
  switch (current.kind) {
    case "gathering":
      return {
        kind: "flush",
        send: { kind: "sending", inFlight: current.pending },
      };
    case "queued-gathering":
      return {
        kind: "queue",
        send: {
          kind: "queued-ready",
          inFlight: current.inFlight,
          queued: current.queued,
        },
      };
    case "idle":
    case "sending":
    case "queued-ready":
      return { kind: "noop" };
    default:
      return assertNever(current satisfies never);
  }
}
