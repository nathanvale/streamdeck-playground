import { streamDeck } from "@elgato/streamdeck";
import type {
  KeyAction,
  KeyDownEvent,
  KeyUpEvent,
  WillAppearEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import {
  actionId,
  controlId,
  deviceId,
  logTime,
  milliseconds,
  valueOrThrow,
} from "../contract/brands.ts";
import type { ActionId, ControlId } from "../contract/brands.ts";
import type {
  DeckCore,
  DeckCorePorts,
  DeckLog,
} from "../contract/deck-core.ts";
import type { Surface, SurfaceResult } from "../contract/surface.ts";
import { formatDeckLogLine } from "../core/deck-log-line.ts";

type KeySettings = Record<string, string | number | boolean | null>;
type OpenPort = DeckCorePorts["open"];

const worked: SurfaceResult = { ok: true };
const failed: SurfaceResult = { ok: false, kind: "display" };
const logScope = "deck";

function svgDataUrl(markup: string): string {
  return `data:image/svg+xml;charset=utf8,${encodeURIComponent(markup)}`;
}

function nowMilliseconds(): ReturnType<DeckCorePorts["now"]> {
  return valueOrThrow(milliseconds(Date.now()));
}

async function attempt(work: () => Promise<void>): Promise<SurfaceResult> {
  try {
    await work();
    return worked;
  } catch {
    return failed;
  }
}

export type SdkAdapter = {
  readonly ports: DeckCorePorts;
  readonly connect: (
    core: DeckCore,
    controls: ReadonlyArray<ControlId>,
  ) => void;
};

export function sdkAdapter(open: OpenPort): SdkAdapter {
  const logger = streamDeck.logger.createScope(logScope);
  const keys = new Map<ActionId, KeyAction<KeySettings>>();

  function write(entry: DeckLog): void {
    const at = valueOrThrow(logTime(new Date(nowMilliseconds()).toISOString()));
    logger.info(formatDeckLogLine({ at, entry }));
  }

  function onKey(
    copy: ActionId,
    work: (key: KeyAction<KeySettings>) => Promise<void>,
  ): Promise<SurfaceResult> {
    const key = keys.get(copy);
    return key === undefined
      ? Promise.resolve(failed)
      : attempt(() => work(key));
  }

  const surface: Surface = {
    drawKey: (copy, card) =>
      onKey(copy, (key) => key.setImage(svgDataUrl(card.image))),
    setStripLayout: () => Promise.resolve(failed),
    drawStrip: () => Promise.resolve(failed),
    setHints: () => Promise.resolve(failed),
    signal: (copy, signal) =>
      onKey(copy, (key) =>
        signal === "warning" ? key.showAlert() : key.showOk(),
      ),
    saveView: (copy, saved) =>
      onKey(copy, async (key) => {
        const current = await key.getSettings();
        await key.setSettings({ ...current, ...saved });
      }),
    jump: () => Promise.resolve(failed),
  };

  const ports: DeckCorePorts = {
    surface,
    open,
    now: nowMilliseconds,
    schedule: (callback, delay) => {
      const timer = setTimeout(() => {
        void callback();
      }, delay);
      return () => {
        clearTimeout(timer);
      };
    },
    log: write,
  };

  function guarded(
    where: "appear" | "input",
    work: () => Promise<unknown>,
  ): Promise<void> {
    return work().then(
      () => undefined,
      () => {
        write({ kind: "caught", where });
      },
    );
  }

  function connect(core: DeckCore, controls: ReadonlyArray<ControlId>): void {
    const handled = new Set<string>(controls);
    const handles = (manifestId: string): boolean => handled.has(manifestId);

    streamDeck.actions.onWillAppear((event: WillAppearEvent<KeySettings>) => {
      if (!handles(event.action.manifestId) || !event.action.isKey()) return;
      const id = actionId(event.action.id);
      const device = deviceId(event.action.device.id);
      const control = controlId(event.action.manifestId);
      if (!id.ok || !device.ok || !control.ok) return;
      keys.set(id.value, event.action);
      void guarded("appear", () =>
        core.appear({
          id: id.value,
          device: device.value,
          control: control.value,
          saved: event.payload.settings,
        }),
      );
    });

    streamDeck.actions.onWillDisappear(
      (event: WillDisappearEvent<KeySettings>) => {
        const id = actionId(event.action.id);
        if (!id.ok) return;
        core.disappear(id.value);
        keys.delete(id.value);
      },
    );

    const press =
      (kind: "keyDown" | "keyUp") =>
      (event: KeyDownEvent<KeySettings> | KeyUpEvent<KeySettings>): void => {
        const id = actionId(event.action.id);
        if (!handles(event.action.manifestId) || !id.ok) return;
        void guarded("input", () => core.input(id.value, { kind }));
      };
    streamDeck.actions.onKeyDown(press("keyDown"));
    streamDeck.actions.onKeyUp(press("keyUp"));
  }

  return { ports, connect };
}
