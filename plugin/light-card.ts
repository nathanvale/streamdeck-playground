import type { CardFreshness, DialCopyState } from "./dial-engine.ts";
import type { LightState } from "./light-connector.ts";

export type LightCard = {
  readonly room: string;
  readonly level: string;
  readonly bar: number;
  readonly status: string;
};

export function lightCard(
  copy: DialCopyState<LightState>,
  freshness: CardFreshness,
): LightCard {
  const status = freshness === "stale" ? "Offline" : "";
  switch (copy.kind) {
    case "unread":
      return {
        room: "Light",
        level: freshness === "stale" ? "Offline" : "",
        bar: 0,
        status,
      };
    case "read":
      switch (copy.state.power) {
        case "off":
          return {
            room: copy.state.roomName,
            level: "Off",
            bar: 0,
            status,
          };
        case "restoring":
          return {
            room: copy.state.roomName,
            level: "On",
            bar: 0,
            status,
          };
        case "on":
          return {
            room: copy.state.roomName,
            level: `${String(copy.state.brightness.value)}%`,
            bar: copy.state.brightness.value,
            status,
          };
        default: {
          const unexpected: never = copy.state satisfies never;
          throw new Error(`unexpected-power:${String(unexpected)}`);
        }
      }
    default: {
      const unexpected: never = copy satisfies never;
      throw new Error(`unexpected-copy:${String(unexpected)}`);
    }
  }
}
