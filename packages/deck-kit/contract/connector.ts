import type {
  CauseCode,
  ConnectorId,
  DiagnosticsKey,
  Milliseconds,
} from "./brands.ts";

export type ConnectorErrorKind =
  | "feed"
  | "setting"
  | "token"
  | "unreachable"
  | "deadline"
  | "refused";

// Interface: What the outside thing reported about one failed call. For a kernel CLI:
// Interface: `recorded` when the envelope's `diagnostics.status` is "available" with a
// Interface: file; `unrecorded` when it answered with a cause code but no record file
// Interface: (no `diagnostics` key: refused before the handler ran; "available" with
// Interface: `file: null`; or "unavailable"); `noAnswer` when no envelope came back.
export type CallTrace =
  | {
      readonly kind: "recorded";
      readonly causeCode: CauseCode;
      readonly diagnostics: DiagnosticsKey;
    }
  | {
      readonly kind: "unrecorded";
      readonly causeCode: CauseCode;
      readonly why: "beforeHandler" | "noFile" | "unavailable";
    }
  | {
      readonly kind: "noAnswer";
      readonly why: "timeout" | "noEnvelope" | "rejected";
    };

export type ConnectorResult<Value> =
  | { readonly ok: true; readonly data: Value }
  | {
      readonly ok: false;
      readonly kind: ConnectorErrorKind;
      readonly trace: CallTrace;
    };

export type WatchEvent<Shared> =
  | { readonly kind: "state"; readonly state: Shared }
  | { readonly kind: "lost"; readonly errorKind: ConnectorErrorKind }
  | { readonly kind: "restored" };

export type WatchHandle = { readonly stop: () => void };

export type ReadMode<Shared> =
  | {
      readonly kind: "poll";
      readonly fetch: () => Promise<ConnectorResult<Shared>>;
      readonly every: Milliseconds;
    }
  | {
      readonly kind: "watch";
      readonly fetch: () => Promise<ConnectorResult<Shared>>;
      readonly watch: (
        listener: (event: WatchEvent<Shared>) => void,
      ) => WatchHandle;
    };

export type SendOutcome<Shared> =
  | { readonly kind: "landed"; readonly state: Shared }
  | {
      readonly kind: "refused";
      readonly errorKind: ConnectorErrorKind;
      readonly trace: CallTrace;
    }
  | { readonly kind: "unknown"; readonly trace: CallTrace };

export type WriteMode<Shared> =
  | { readonly kind: "readOnly" }
  | {
      readonly kind: "sends";
      readonly send: (target: Shared) => Promise<SendOutcome<Shared>>;
    };

// Interface: Precondition: `fetch` and `send` always settle within the Connector's own
// Interface: time limit, cap their output, and return failures as values, never reject.
export type Connector<Shared> = {
  readonly id: ConnectorId;
  readonly read: ReadMode<Shared>;
  readonly write: WriteMode<Shared>;
  readonly linger: Milliseconds;
};
