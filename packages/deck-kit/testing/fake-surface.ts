import type { ActionId, LayoutPath } from "../contract/brands.ts";
import type {
  DialHints,
  KeyCard,
  SavedView,
  Signal,
  StripCard,
} from "../contract/recipes.ts";
import type { Surface, SurfaceResult } from "../contract/surface.ts";

const worked: SurfaceResult = { ok: true };
const failed: SurfaceResult = { ok: false, kind: "display" };

export type FakeSurface = {
  readonly surface: Surface;
  readonly keys: Array<{ readonly copy: ActionId; readonly card: KeyCard }>;
  readonly strips: Array<{ readonly copy: ActionId; readonly card: StripCard }>;
  readonly layouts: Array<{
    readonly copy: ActionId;
    readonly layout: LayoutPath;
  }>;
  readonly hints: Array<{ readonly copy: ActionId; readonly hints: DialHints }>;
  readonly saves: Array<{ readonly copy: ActionId; readonly saved: SavedView }>;
  readonly signals: Array<{ readonly copy: ActionId; readonly signal: Signal }>;
  readonly jumps: number;
  readonly fail: {
    drawKey: boolean;
    drawStrip: boolean;
    setStripLayout: boolean;
    setHints: boolean;
    saveView: boolean;
    signal: boolean;
  };
  readonly hold: { drawKey: boolean; drawStrip: boolean };
  readonly release: () => void;
  readonly active: () => number;
  readonly overlaps: () => number;
};

export function fakeSurface(): FakeSurface {
  const keys: FakeSurface["keys"] = [];
  const strips: FakeSurface["strips"] = [];
  const layouts: FakeSurface["layouts"] = [];
  const hints: FakeSurface["hints"] = [];
  const saves: FakeSurface["saves"] = [];
  const signals: FakeSurface["signals"] = [];
  const fail = {
    drawKey: false,
    drawStrip: false,
    setStripLayout: false,
    setHints: false,
    saveView: false,
    signal: false,
  };
  const hold = { drawKey: false, drawStrip: false };
  const waiting: Array<() => void> = [];
  const counts = { active: 0, overlaps: 0 };

  async function drawKey(
    copy: ActionId,
    card: KeyCard,
  ): Promise<SurfaceResult> {
    counts.active += 1;
    if (counts.active > 1) counts.overlaps += 1;
    keys.push({ copy, card });
    if (hold.drawKey)
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    counts.active -= 1;
    return fail.drawKey ? failed : worked;
  }

  async function drawStrip(
    copy: ActionId,
    card: StripCard,
  ): Promise<SurfaceResult> {
    counts.active += 1;
    if (counts.active > 1) counts.overlaps += 1;
    strips.push({ copy, card });
    if (hold.drawStrip)
      await new Promise<void>((resolve) => {
        waiting.push(resolve);
      });
    counts.active -= 1;
    return fail.drawStrip ? failed : worked;
  }

  const unbuilt = (): Promise<SurfaceResult> => Promise.resolve(failed);

  return {
    surface: {
      drawKey,
      setStripLayout: (copy, layout) => {
        layouts.push({ copy, layout });
        return Promise.resolve(fail.setStripLayout ? failed : worked);
      },
      drawStrip,
      setHints: (copy, value) => {
        hints.push({ copy, hints: value });
        return Promise.resolve(fail.setHints ? failed : worked);
      },
      signal: (copy, signal) => {
        signals.push({ copy, signal });
        return Promise.resolve(fail.signal ? failed : worked);
      },
      saveView: (copy, saved) => {
        saves.push({ copy, saved });
        return Promise.resolve(fail.saveView ? failed : worked);
      },
      jump: unbuilt,
    },
    keys,
    strips,
    layouts,
    hints,
    saves,
    signals,
    jumps: 0,
    fail,
    hold,
    release: () => {
      for (const resolve of waiting.splice(0)) resolve();
    },
    active: () => counts.active,
    overlaps: () => counts.overlaps,
  };
}
