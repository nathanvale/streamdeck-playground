import type { BrandResult } from "./brands.ts";

export type LightWatchLine =
  | {
      readonly kind: "state";
      readonly power: "on" | "off";
      readonly brightnessPercent: number;
      readonly room: string;
    }
  | { readonly kind: "lost"; readonly causeCode: string }
  | { readonly kind: "restored" };

export declare function parseLightWatchLine(
  line: string,
): BrandResult<LightWatchLine, "invalid-watch-line">;
