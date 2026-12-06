import { streamDeck } from "@elgato/streamdeck";
import type {
  DialAction,
  KeyAction,
  WillAppearEvent,
} from "@elgato/streamdeck";
import {
  actionId,
  clicks,
  controlId,
  deviceId,
  logTime,
  milliseconds,
  stripCoordinate,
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

type ActionSettings = Record<string, string | number | boolean | null>;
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

type ActionRef = { readonly id: string; readonly manifestId: string };
type SdkWillDisappearEvent = { readonly action: { readonly id: string } };
type SdkActionEvent = { readonly action: ActionRef };
type SdkDialRotateEvent = {
  readonly action: ActionRef;
  readonly payload: { readonly ticks: number; readonly pressed: boolean };
};
type SdkTouchTapEvent = {
  readonly action: ActionRef;
  readonly payload: {
    readonly tapPos: ReadonlyArray<number>;
    readonly hold: boolean;
  };
};

export type SdkHost = {
  readonly actions: {
    readonly onWillAppear: (
      listener: (event: WillAppearEvent<ActionSettings>) => void,
    ) => unknown;
    readonly onWillDisappear: (
      listener: (event: SdkWillDisappearEvent) => void,
    ) => unknown;
    readonly onKeyDown: (listener: (event: SdkActionEvent) => void) => unknown;
    readonly onKeyUp: (listener: (event: SdkActionEvent) => void) => unknown;
    readonly onDialDown: (listener: (event: SdkActionEvent) => void) => unknown;
    readonly onDialRotate: (
      listener: (event: SdkDialRotateEvent) => void,
    ) => unknown;
    readonly onDialUp: (listener: (event: SdkActionEvent) => void) => unknown;
    readonly onTouchTap: (
      listener: (event: SdkTouchTapEvent) => void,
    ) => unknown;
  };
  readonly logger: {
    readonly createScope: (scope: string) => {
      readonly info: (line: string) => void;
    };
  };
};

export type SdkAdapter = {
  readonly ports: DeckCorePorts;
  readonly connect: (
    core: DeckCore,
    controls: ReadonlyArray<ControlId>,
  ) => void;
};

export function sdkAdapter(
  open: OpenPort,
  host: SdkHost = streamDeck,
): SdkAdapter {
  const logger = host.logger.createScope(logScope);
  const keys = new Map<ActionId, KeyAction<ActionSettings>>();
  const dials = new Map<ActionId, DialAction<ActionSettings>>();

  function write(entry: DeckLog): void {
    const at = valueOrThrow(logTime(new Date(nowMilliseconds()).toISOString()));
    logger.info(formatDeckLogLine({ at, entry }));
  }

  function onKey(
    copy: ActionId,
    work: (key: KeyAction<ActionSettings>) => Promise<void>,
  ): Promise<SurfaceResult> {
    const key = keys.get(copy);
    return key === undefined
      ? Promise.resolve(failed)
      : attempt(() => work(key));
  }

  function onDial(
    copy: ActionId,
    work: (dial: DialAction<ActionSettings>) => Promise<void>,
  ): Promise<SurfaceResult> {
    const dial = dials.get(copy);
    return dial === undefined
      ? Promise.resolve(failed)
      : attempt(() => work(dial));
  }

  const surface: Surface = {
    drawKey: (copy, card) =>
      onKey(copy, (key) => key.setImage(svgDataUrl(card.image))),
    setStripLayout: (copy, layout) =>
      onDial(copy, (dial) => dial.setFeedbackLayout(layout)),
    drawStrip: (copy, card) =>
      onDial(copy, (dial) => dial.setFeedback(Object.fromEntries(card.values))),
    setHints: (copy, hints) =>
      onDial(copy, (dial) =>
        dial.setTriggerDescription({
          rotate: hints.turn,
          push: hints.press,
          touch: hints.touch,
          longTouch: hints.longTouch,
        }),
      ),
    signal: (copy, signal) => {
      const key = keys.get(copy);
      if (key !== undefined)
        return attempt(() =>
          signal === "warning" ? key.showAlert() : key.showOk(),
        );
      const dial = dials.get(copy);
      if (dial !== undefined)
        return signal === "warning"
          ? attempt(() => dial.showAlert())
          : Promise.resolve(worked);
      return Promise.resolve(failed);
    },
    saveView: (copy, saved) => {
      const target = keys.get(copy) ?? dials.get(copy);
      if (target === undefined) return Promise.resolve(failed);
      return attempt(async () => {
        const current = await target.getSettings();
        await target.setSettings({ ...current, ...saved });
      });
    },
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
    const pressedTurned = new Set<ActionId>();
    const handles = (manifestId: string): boolean => handled.has(manifestId);

    host.actions.onWillAppear((event) => {
      if (!handles(event.action.manifestId)) return;
      const id = actionId(event.action.id);
      const device = deviceId(event.action.device.id);
      const control = controlId(event.action.manifestId);
      if (!id.ok || !device.ok || !control.ok) return;
      if (event.action.isKey()) keys.set(id.value, event.action);
      else if (event.action.isDial()) dials.set(id.value, event.action);
      else return;
      void guarded("appear", () =>
        core.appear({
          id: id.value,
          device: device.value,
          control: control.value,
          saved: event.payload.settings,
        }),
      );
    });

    host.actions.onWillDisappear((event) => {
      const id = actionId(event.action.id);
      if (!id.ok) return;
      core.disappear(id.value);
      keys.delete(id.value);
      dials.delete(id.value);
      pressedTurned.delete(id.value);
    });

    const press =
      (kind: "keyDown" | "keyUp") =>
      (event: SdkActionEvent): void => {
        const id = actionId(event.action.id);
        if (!handles(event.action.manifestId) || !id.ok) return;
        void guarded("input", () => core.input(id.value, { kind }));
      };
    host.actions.onKeyDown(press("keyDown"));
    host.actions.onKeyUp(press("keyUp"));

    host.actions.onDialDown((event) => {
      const id = actionId(event.action.id);
      if (!handles(event.action.manifestId) || !id.ok) return;
      pressedTurned.delete(id.value);
    });

    host.actions.onDialRotate((event) => {
      const id = actionId(event.action.id);
      const delta = clicks(event.payload.ticks);
      if (!handles(event.action.manifestId) || !id.ok || !delta.ok) return;
      if (event.payload.pressed) pressedTurned.add(id.value);
      const dial = event.payload.pressed ? "pushedIn" : "released";
      void guarded("input", () =>
        core.input(id.value, { kind: "turn", clicks: delta.value, dial }),
      );
    });

    host.actions.onDialUp((event) => {
      const id = actionId(event.action.id);
      if (!handles(event.action.manifestId) || !id.ok) return;
      if (pressedTurned.delete(id.value)) return;
      void guarded("input", () => core.input(id.value, { kind: "dialPress" }));
    });

    host.actions.onTouchTap((event) => {
      const id = actionId(event.action.id);
      const tapX = event.payload.tapPos[0];
      const tapY = event.payload.tapPos[1];
      if (tapX === undefined || tapY === undefined) return;
      const x = stripCoordinate(tapX);
      const y = stripCoordinate(tapY);
      if (!handles(event.action.manifestId) || !id.ok || !x.ok || !y.ok) return;
      const kind = event.payload.hold ? "longTouch" : "stripTap";
      void guarded("input", () =>
        core.input(id.value, { kind, at: { x: x.value, y: y.value } }),
      );
    });
  }

  return { ports, connect };
}
