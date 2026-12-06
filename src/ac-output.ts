export type AcFeedOutput =
  | {
      readonly roomName: string;
      readonly mode: "off";
      readonly maxTemperature: number;
      readonly temperatureStep: number;
    }
  | {
      readonly roomName: string;
      readonly mode: "cool";
      readonly targetTemperature: number;
      readonly maxTemperature: number;
      readonly temperatureStep: number;
    };
