import type {
  DialRotateEvent,
  DialUpEvent,
  TouchTapEvent,
  WillDisappearEvent,
} from "@elgato/streamdeck";
import { actionId, clicks } from "./brands.ts";
import type { DialEngine } from "./dial-engine.ts";

export function forwardDialDisappear<State, Card, Data>(
  dial: DialEngine<State, Card, Data>,
  event: WillDisappearEvent,
): void {
  const id = actionId(event.action.id);
  if (!id.ok) return;
  dial.disappear(id.value);
}

export async function forwardDialRotate<State, Card, Data>(
  dial: DialEngine<State, Card, Data>,
  event: DialRotateEvent,
): Promise<void> {
  const id = actionId(event.action.id);
  const delta = clicks(event.payload.ticks);
  if (!id.ok || !delta.ok) return;
  await dial.turn(id.value, delta.value);
}

export async function forwardDialPress<State, Card, Data>(
  dial: DialEngine<State, Card, Data>,
  event: DialUpEvent,
): Promise<void> {
  const id = actionId(event.action.id);
  if (!id.ok) return;
  await dial.dialPress(id.value);
}

export async function forwardStripTap<State, Card, Data>(
  dial: DialEngine<State, Card, Data>,
  event: TouchTapEvent,
): Promise<void> {
  const id = actionId(event.action.id);
  if (!id.ok) return;
  await dial.stripTap(id.value, event.payload.hold ? "long" : "short");
}
