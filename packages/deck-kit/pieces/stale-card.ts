import type { StaleCards } from "../contract/pieces.ts";
import type { Look } from "../contract/recipes.ts";

export function withStale<Shared, View, Card>(
  cards: StaleCards<Shared, View, Card>,
): Look<Shared, View, Card> {
  const { fresh, unread, offline, markStale } = cards;
  return (reading, view) => {
    switch (reading.kind) {
      case "unread":
        return unread;
      case "failing":
        return offline;
      case "read": {
        const card = fresh(reading.state, view);
        return reading.freshness === "stale" ? markStale(card) : card;
      }
      default:
        return reading satisfies never;
    }
  };
}
