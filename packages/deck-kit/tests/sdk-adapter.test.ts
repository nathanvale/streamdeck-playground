import { expect, test } from "bun:test";
import {
  actionId,
  clicks,
  controlId,
  valueOrThrow,
} from "../contract/brands.ts";
import type { ActionId, DeckCore, DeckInput } from "../index.ts";
import { sdkAdapter } from "../stream-deck/sdk-adapter.ts";
import type { SdkHost } from "../stream-deck/sdk-adapter.ts";
import { settle } from "./support/rig.ts";

const dialControl = valueOrThrow(controlId("test.dial"));

function fakeHost() {
  let dialDown:
    | ((event: {
        readonly action: { readonly id: string; readonly manifestId: string };
      }) => void)
    | undefined;
  let dialRotate:
    | ((event: {
        readonly action: { readonly id: string; readonly manifestId: string };
        readonly payload: { readonly ticks: number; readonly pressed: boolean };
      }) => void)
    | undefined;
  let dialUp:
    | ((event: {
        readonly action: { readonly id: string; readonly manifestId: string };
      }) => void)
    | undefined;
  let willDisappear:
    | ((event: { readonly action: { readonly id: string } }) => void)
    | undefined;

  const host: SdkHost = {
    actions: {
      onWillAppear: () => undefined,
      onWillDisappear: (listener) => {
        willDisappear = listener;
      },
      onKeyDown: () => undefined,
      onKeyUp: () => undefined,
      onDialDown: (listener) => {
        dialDown = listener;
      },
      onDialRotate: (listener) => {
        dialRotate = listener;
      },
      onDialUp: (listener) => {
        dialUp = listener;
      },
      onTouchTap: () => undefined,
    },
    logger: {
      createScope: () => ({ info: () => undefined }),
    },
  };

  return {
    host,
    dialDown: (id: string) =>
      dialDown?.({ action: { id, manifestId: dialControl } }),
    dialRotate: (id: string, ticks: number, pressed: boolean) =>
      dialRotate?.({
        action: { id, manifestId: dialControl },
        payload: { ticks, pressed },
      }),
    dialUp: (id: string) =>
      dialUp?.({ action: { id, manifestId: dialControl } }),
    disappear: (id: string) => willDisappear?.({ action: { id } }),
  };
}

function recordingCore(): {
  readonly core: DeckCore;
  readonly inputs: Array<{
    readonly copy: ActionId;
    readonly input: DeckInput;
  }>;
} {
  const inputs: Array<{ readonly copy: ActionId; readonly input: DeckInput }> =
    [];
  const core: DeckCore = {
    appear: () => Promise.resolve({ kind: "placed" }),
    disappear: () => undefined,
    input: (copy, input) => {
      inputs.push({ copy, input });
      return Promise.resolve();
    },
    event: () => undefined,
    stop: () => undefined,
  };
  return { core, inputs };
}

test("a Pressed turn skips the release dialPress while a plain dialDown and dialUp sends dialPress", async () => {
  const sdk = fakeHost();
  const recorded = recordingCore();
  const adapter = sdkAdapter(
    () => Promise.resolve({ kind: "opened" }),
    sdk.host,
  );
  adapter.connect(recorded.core, [dialControl]);

  sdk.dialDown("dial-a");
  sdk.dialRotate("dial-a", 1, true);
  sdk.dialUp("dial-a");
  await settle();

  expect(recorded.inputs).toEqual([
    {
      copy: valueOrThrow(actionId("dial-a")),
      input: {
        kind: "turn",
        clicks: valueOrThrow(clicks(1)),
        dial: "pushedIn",
      },
    },
  ]);

  sdk.dialDown("dial-a");
  sdk.dialUp("dial-a");
  await settle();

  expect(recorded.inputs).toEqual([
    {
      copy: valueOrThrow(actionId("dial-a")),
      input: {
        kind: "turn",
        clicks: valueOrThrow(clicks(1)),
        dial: "pushedIn",
      },
    },
    {
      copy: valueOrThrow(actionId("dial-a")),
      input: { kind: "dialPress" },
    },
  ]);

  sdk.dialDown("dial-a");
  sdk.dialRotate("dial-a", 1, true);
  sdk.dialDown("dial-b");
  sdk.dialUp("dial-b");
  sdk.dialUp("dial-a");
  sdk.disappear("dial-a");
  await settle();

  expect(recorded.inputs.slice(2)).toEqual([
    {
      copy: valueOrThrow(actionId("dial-a")),
      input: {
        kind: "turn",
        clicks: valueOrThrow(clicks(1)),
        dial: "pushedIn",
      },
    },
    {
      copy: valueOrThrow(actionId("dial-b")),
      input: { kind: "dialPress" },
    },
  ]);
});
