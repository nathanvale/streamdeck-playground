import { streamDeck } from "@elgato/streamdeck";
import type {
  DialAction,
  DialRotateEvent,
  DialUpEvent,
  KeyAction,
  KeyDownEvent,
  KeyUpEvent,
  TouchTapEvent,
  WillAppearEvent,
  WillDisappearEvent,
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

export type SdkAdapter = {
  readonly ports: DeckCorePorts;
  readonly connect: (
    core: DeckCore,
    controls: ReadonlyArray<ControlId>,
  ) => void;
};

export function sdkAdapter(open: OpenPort): SdkAdapter {
  const logger = streamDeck.logger.createScope(logScope);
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
    const handles = (manifestId: string): boolean => handled.has(manifestId);

    streamDeck.actions.onWillAppear(
      (event: WillAppearEvent<ActionSettings>) => {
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
      },
    );

    streamDeck.actions.onWillDisappear(
      (event: WillDisappearEvent<ActionSettings>) => {
        const id = actionId(event.action.id);
        if (!id.ok) return;
        core.disappear(id.value);
        keys.delete(id.value);
        dials.delete(id.value);
      },
    );

    const press =
      (kind: "keyDown" | "keyUp") =>
      (
        event: KeyDownEvent<ActionSettings> | KeyUpEvent<ActionSettings>,
      ): void => {
        const id = actionId(event.action.id);
        if (!handles(event.action.manifestId) || !id.ok) return;
        void guarded("input", () => core.input(id.value, { kind }));
      };
    streamDeck.actions.onKeyDown(press("keyDown"));
    streamDeck.actions.onKeyUp(press("keyUp"));

    streamDeck.actions.onDialRotate(
      (event: DialRotateEvent<ActionSettings>) => {
        const id = actionId(event.action.id);
        const delta = clicks(event.payload.ticks);
        if (!handles(event.action.manifestId) || !id.ok || !delta.ok) return;
        const dial = event.payload.pressed ? "pushedIn" : "released";
        void guarded("input", () =>
          core.input(id.value, { kind: "turn", clicks: delta.value, dial }),
        );
      },
    );

    streamDeck.actions.onDialUp((event: DialUpEvent<ActionSettings>) => {
      const id = actionId(event.action.id);
      if (!handles(event.action.manifestId) || !id.ok) return;
      void guarded("input", () => core.input(id.value, { kind: "dialPress" }));
    });

    streamDeck.actions.onTouchTap((event: TouchTapEvent<ActionSettings>) => {
      const id = actionId(event.action.id);
      const x = stripCoordinate(event.payload.tapPos[0]);
      const y = stripCoordinate(event.payload.tapPos[1]);
      if (!handles(event.action.manifestId) || !id.ok || !x.ok || !y.ok) return;
      const kind = event.payload.hold ? "longTouch" : "stripTap";
      void guarded("input", () =>
        core.input(id.value, { kind, at: { x: x.value, y: y.value } }),
      );
    });
  }

  return { ports, connect };
}
