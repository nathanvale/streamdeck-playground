import { expect, test } from "bun:test";
import { clicks, layoutPath, stripCoordinate, valueOrThrow } from "deck-kit";
import type { DialRecipe, NoView, SharedReading, StripCard } from "deck-kit";
import { lightDial as lightDialValue } from "../../plugin/recipes/light-dial.ts";
import type { LightState } from "../../plugin/recipes/light-dial.ts";

const lightDial: DialRecipe<LightState, NoView> = lightDialValue;

const noView: NoView = { kind: "none" };
const origin = {
  x: valueOrThrow(stripCoordinate(0)),
  y: valueOrThrow(stripCoordinate(0)),
};

function reading(
  state: LightState,
  freshness: "fresh" | "stale" = "fresh",
): SharedReading<LightState> {
  return { kind: "read", state, freshness };
}

function cardValues(card: StripCard): Record<string, string | number> {
  return Object.fromEntries(card.values.entries());
}

test("Turn steps brightness by 5 and Pressed turn steps brightness by 1", () => {
  const state: LightState = { roomName: "Study", power: "on", brightness: 40 };

  expect(lightDial.turn(state, noView, valueOrThrow(clicks(1)))).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 45 },
  });
  expect(lightDial.turn(state, noView, valueOrThrow(clicks(-1)))).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 35 },
  });
  expect(lightDial.pressedTurn(state, noView, valueOrThrow(clicks(1)))).toEqual(
    {
      kind: "send",
      target: { roomName: "Study", power: "on", brightness: 41 },
    },
  );
  expect(
    lightDial.pressedTurn(state, noView, valueOrThrow(clicks(-1))),
  ).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 39 },
  });
});

test("Turn clamps at 100 percent and turns off below the lowest on-level of 1 percent", () => {
  expect(
    lightDial.turn(
      { roomName: "Study", power: "on", brightness: 98 },
      noView,
      valueOrThrow(clicks(1)),
    ),
  ).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 100 },
  });
  expect(
    lightDial.turn(
      { roomName: "Study", power: "on", brightness: 100 },
      noView,
      valueOrThrow(clicks(1)),
    ),
  ).toEqual({ kind: "none" });
  expect(
    lightDial.turn(
      { roomName: "Study", power: "on", brightness: 6 },
      noView,
      valueOrThrow(clicks(-1)),
    ),
  ).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 1 },
  });
  expect(
    lightDial.turn(
      { roomName: "Study", power: "on", brightness: 6 },
      noView,
      valueOrThrow(clicks(-3)),
    ),
  ).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "off" },
  });
  expect(
    lightDial.turn(
      { roomName: "Study", power: "on", brightness: 1 },
      noView,
      valueOrThrow(clicks(-1)),
    ),
  ).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "off" },
  });
});

test("Turn scales proportionally for multi-Click Turn and starts from 1 percent when off", () => {
  expect(
    lightDial.turn(
      { roomName: "Study", power: "on", brightness: 20 },
      noView,
      valueOrThrow(clicks(6)),
    ),
  ).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 50 },
  });

  const off: LightState = { roomName: "Study", power: "off" };
  expect(lightDial.turn(off, noView, valueOrThrow(clicks(1)))).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 1 },
  });
  expect(lightDial.turn(off, noView, valueOrThrow(clicks(3)))).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "on", brightness: 11 },
  });
  expect(lightDial.turn(off, noView, valueOrThrow(clicks(-2)))).toEqual({
    kind: "none",
  });
});

test("Dial press toggles off and restoring; Turn while restoring, Strip tap and Long touch return none", () => {
  const on: LightState = { roomName: "Study", power: "on", brightness: 65 };
  const off: LightState = { roomName: "Study", power: "off" };
  const restoring: LightState = { roomName: "Study", power: "restoring" };

  expect(lightDial.press(on, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "off" },
  });
  expect(lightDial.press(off, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "restoring" },
  });
  expect(lightDial.press(restoring, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "off" },
  });
  expect(lightDial.turn(restoring, noView, valueOrThrow(clicks(1)))).toEqual({
    kind: "none",
  });
  expect(
    lightDial.pressedTurn(restoring, noView, valueOrThrow(clicks(-1))),
  ).toEqual({ kind: "none" });
  expect(lightDial.tap(on, noView, origin)).toEqual({ kind: "none" });
  expect(lightDial.longTouch(on, noView, origin)).toEqual({ kind: "none" });
});

test("three separate counter-clockwise Clicks from 6 percent end off", () => {
  let current: LightState = { roomName: "Study", power: "on", brightness: 6 };
  for (let count = 0; count < 3; count += 1) {
    const intent = lightDial.turn(current, noView, valueOrThrow(clicks(-1)));
    if (intent.kind === "send") current = intent.target;
  }
  expect(current).toEqual({ roomName: "Study", power: "off" });
});

test("property: counter-clockwise Turn gives at least 1 percent on or exact off, never 0 percent on, and Turn is monotonic", () => {
  for (const mode of ["turn", "pressedTurn"] as const) {
    for (let start = 1; start <= 100; start += 9) {
      const state: LightState = {
        roomName: "Study",
        power: "on",
        brightness: start,
      };
      let previous = 0;
      for (let delta = -25; delta <= 25; delta += 1) {
        const intent = lightDial[mode](
          state,
          noView,
          valueOrThrow(clicks(delta)),
        );
        const level =
          intent.kind === "none"
            ? start
            : intent.kind === "send" && intent.target.power === "on"
              ? intent.target.brightness
              : 0;
        if (intent.kind === "send" && intent.target.power === "on") {
          expect(intent.target.brightness).toBeGreaterThanOrEqual(1);
          expect(intent.target.brightness).toBeLessThanOrEqual(100);
        }
        expect(level).toBeGreaterThanOrEqual(previous);
        previous = level;
      }
    }
  }
});

test("card shows room, level and bar when on, Off when off, On when restoring, Offline when stale or failing", () => {
  const onCard = lightDial.card(
    reading({ roomName: "Study", power: "on", brightness: 65 }),
    noView,
  );
  expect(onCard.layout).toBe(
    valueOrThrow(layoutPath("layouts/light-card.json")),
  );
  expect(cardValues(onCard)).toEqual({
    room: "Study",
    level: "65%",
    bar: 65,
    status: "",
  });

  expect(
    cardValues(
      lightDial.card(reading({ roomName: "Study", power: "off" }), noView),
    ),
  ).toEqual({ room: "Study", level: "Off", bar: 0, status: "" });

  expect(
    cardValues(
      lightDial.card(
        reading({ roomName: "Study", power: "restoring" }),
        noView,
      ),
    ),
  ).toEqual({ room: "Study", level: "On", bar: 0, status: "" });

  expect(
    cardValues(
      lightDial.card(
        reading({ roomName: "Study", power: "on", brightness: 65 }, "stale"),
        noView,
      ),
    ),
  ).toEqual({ room: "Study", level: "65%", bar: 65, status: "Offline" });

  expect(cardValues(lightDial.card({ kind: "unread" }, noView))).toEqual({
    room: "Light",
    level: "",
    bar: 0,
    status: "",
  });

  expect(cardValues(lightDial.card({ kind: "failing" }, noView))).toEqual({
    room: "Light",
    level: "Offline",
    bar: 0,
    status: "Offline",
  });
});

test("view saves nothing and Hints describe all four interactions", () => {
  expect(lightDial.view.parse({ anything: true })).toEqual(noView);
  expect(lightDial.view.save(noView)).toEqual({});
  expect(lightDial.hints).toEqual({
    turn: "Adjust brightness",
    press: "Switch off or restore",
    touch: "No action",
    longTouch: "No action",
  });
});
