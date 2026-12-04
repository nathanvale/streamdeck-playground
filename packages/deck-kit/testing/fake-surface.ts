import type { ActionId } from "../contract/brands.ts";
import type { KeyCard, SavedView, Signal } from "../contract/recipes.ts";
import type { Surface, SurfaceResult } from "../contract/surface.ts";

const worked: SurfaceResult = { ok: true };
const failed: SurfaceResult = { ok: false, kind: "display" };

export type FakeSurface = {
  readonly surface: Surface;
  readonly keys: Array<{ readonly copy: ActionId; readonly card: KeyCard }>;
  readonly saves: Array<{ readonly copy: ActionId; readonly saved: SavedView }>;
  readonly signals: Array<{ readonly copy: ActionId; readonly signal: Signal }>;
  readonly jumps: number;
  readonly fail: {
    drawKey: boolean;
    saveView: boolean;
    signal: boolean;
  };
  readonly hold: { drawKey: boolean };
  readonly release: () => void;
  readonly active: () => number;
  readonly overlaps: () => number;
};

export function fakeSurface(): FakeSurface {
  const keys: FakeSurface["keys"] = [];
  const saves: FakeSurface["saves"] = [];
  const signals: FakeSurface["signals"] = [];
  const fail = { drawKey: false, saveView: false, signal: false };
  const hold = { drawKey: false };
  const waiting: Array<() => void> = [];
  const counts = { active: 0, overlaps: 0 };

  async function draw(copy: ActionId, card: KeyCard): Promise<SurfaceResult> {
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

  const unbuilt = (): Promise<SurfaceResult> => Promise.resolve(failed);

  return {
    surface: {
      drawKey: draw,
      setStripLayout: unbuilt,
      drawStrip: unbuilt,
      setHints: unbuilt,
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
