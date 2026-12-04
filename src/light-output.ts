export type LightCliOutput =
  | { readonly roomName: string; readonly power: "off" }
  | {
      readonly roomName: string;
      readonly power: "on";
      readonly brightnessPercent: number;
    };
