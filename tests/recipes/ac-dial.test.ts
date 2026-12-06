import { expect, test } from "bun:test";
import { clicks, layoutPath, stripCoordinate, valueOrThrow } from "deck-kit";
import type { DialRecipe, NoView, SharedReading, StripCard } from "deck-kit";
import { acDial as acDialValue } from "../../plugin/recipes/ac-dial.ts";
import type { AcState } from "../../plugin/recipes/ac-dial.ts";

const acDial: DialRecipe<AcState, NoView> = acDialValue;

const noView: NoView = { kind: "none" };
const origin = {
  x: valueOrThrow(stripCoordinate(0)),
  y: valueOrThrow(stripCoordinate(0)),
};

function reading(
  state: AcState,
  freshness: "fresh" | "stale" = "fresh",
): SharedReading<AcState> {
  return { kind: "read", state, freshness };
}

function cardValues(card: StripCard): Record<string, string | number> {
  return Object.fromEntries(card.values.entries());
}

test("Dial press toggles cooling on and off; Strip tap and Long touch return none", () => {
  const off: AcState = {
    roomName: "Study",
    mode: "off",
    maxTemperature: 30,
    temperatureStep: 1,
  };
  const starting: AcState = {
    roomName: "Study",
    mode: "starting",
    maxTemperature: 30,
    temperatureStep: 1,
  };
  const cool: AcState = {
    roomName: "Study",
    mode: "cool",
    targetTemperature: 22,
    maxTemperature: 30,
    temperatureStep: 1,
  };

  expect(acDial.press(off, noView)).toEqual({
    kind: "send",
    target: starting,
  });
  expect(acDial.press(cool, noView)).toEqual({
    kind: "send",
    target: off,
  });
  expect(acDial.press(starting, noView)).toEqual({
    kind: "send",
    target: off,
  });
  expect(acDial.tap(cool, noView, origin)).toEqual({ kind: "none" });
  expect(acDial.longTouch(cool, noView, origin)).toEqual({ kind: "none" });
});

test("Turn while off or starting is ignored", () => {
  const off: AcState = {
    roomName: "Study",
    mode: "off",
    maxTemperature: 30,
    temperatureStep: 1,
  };
  const starting: AcState = {
    roomName: "Study",
    mode: "starting",
    maxTemperature: 30,
    temperatureStep: 1,
  };

  expect(acDial.turn(off, noView, valueOrThrow(clicks(1)))).toEqual({
    kind: "none",
  });
  expect(acDial.turn(off, noView, valueOrThrow(clicks(-1)))).toEqual({
    kind: "none",
  });
  expect(acDial.pressedTurn(off, noView, valueOrThrow(clicks(2)))).toEqual({
    kind: "none",
  });
  expect(acDial.turn(starting, noView, valueOrThrow(clicks(1)))).toEqual({
    kind: "none",
  });
});

test("Turn steps target temperature by entity temperatureStep and clamps between 16 and maxTemperature", () => {
  const state: AcState = {
    roomName: "Study",
    mode: "cool",
    targetTemperature: 22,
    maxTemperature: 28,
    temperatureStep: 0.5,
  };

  expect(acDial.turn(state, noView, valueOrThrow(clicks(1)))).toEqual({
    kind: "send",
    target: { ...state, targetTemperature: 22.5 },
  });
  expect(acDial.turn(state, noView, valueOrThrow(clicks(-2)))).toEqual({
    kind: "send",
    target: { ...state, targetTemperature: 21 },
  });
  expect(acDial.turn(state, noView, valueOrThrow(clicks(-40)))).toEqual({
    kind: "send",
    target: { ...state, targetTemperature: 16 },
  });
  expect(acDial.turn(state, noView, valueOrThrow(clicks(40)))).toEqual({
    kind: "send",
    target: { ...state, targetTemperature: 28 },
  });
  expect(
    acDial.turn(
      { ...state, targetTemperature: 16 },
      noView,
      valueOrThrow(clicks(-1)),
    ),
  ).toEqual({ kind: "none" });
  expect(
    acDial.turn(
      { ...state, targetTemperature: 28 },
      noView,
      valueOrThrow(clicks(1)),
    ),
  ).toEqual({ kind: "none" });
});

function nextSeed(seed: number): number {
  return (seed * 1664525 + 1013904223) >>> 0;
}

function assertBoundedWalk(
  start: number,
  maxTemperature: number,
  temperatureStep: number,
  initialSeed: number,
): number {
  let seed = initialSeed;
  let current: AcState = {
    roomName: "Study",
    mode: "cool",
    targetTemperature: start,
    maxTemperature,
    temperatureStep,
  };
  for (let stepIndex = 0; stepIndex < 24; stepIndex += 1) {
    seed = nextSeed(seed);
    const rawDelta = (seed % 21) - 10;
    const mode = stepIndex % 2 === 0 ? "turn" : "pressedTurn";
    const intent = acDial[mode](
      current,
      noView,
      valueOrThrow(clicks(rawDelta)),
    );
    if (intent.kind !== "send") continue;
    expect(intent.target.mode).toBe("cool");
    if (intent.target.mode !== "cool") continue;
    expect(intent.target.targetTemperature).toBeGreaterThanOrEqual(16);
    expect(intent.target.targetTemperature).toBeLessThanOrEqual(maxTemperature);
    current = intent.target;
  }
  return seed;
}

test("property: every target temperature sent stays between 16 and maxTemperature for any start, max_temp, step and Clicks", () => {
  const maxTemps = [16, 20, 25, 28, 30, 32];
  const steps = [0.5, 1, 2, 2.5];
  let seed = 20261206;

  for (const maxTemperature of maxTemps) {
    const starts = [
      10,
      15.5,
      16,
      Math.min(maxTemperature, 19.5),
      maxTemperature,
      maxTemperature + 5,
    ];
    for (const temperatureStep of steps) {
      for (const start of starts) {
        seed = assertBoundedWalk(start, maxTemperature, temperatureStep, seed);
      }
    }
  }
});

test("card shows room, temperature and bar when cooling, Off when off, Cool when starting, Offline when stale or failing", () => {
  const coolCard = acDial.card(
    reading({
      roomName: "Study",
      mode: "cool",
      targetTemperature: 23,
      maxTemperature: 30,
      temperatureStep: 1,
    }),
    noView,
  );
  expect(coolCard.layout).toBe(
    valueOrThrow(layoutPath("layouts/ac-card.json")),
  );
  expect(cardValues(coolCard)).toEqual({
    room: "Study",
    level: "23°C",
    bar: 50,
    status: "",
  });

  expect(
    cardValues(
      acDial.card(
        reading({
          roomName: "Study",
          mode: "off",
          maxTemperature: 30,
          temperatureStep: 1,
        }),
        noView,
      ),
    ),
  ).toEqual({ room: "Study", level: "Off", bar: 0, status: "" });

  expect(
    cardValues(
      acDial.card(
        reading({
          roomName: "Study",
          mode: "starting",
          maxTemperature: 30,
          temperatureStep: 1,
        }),
        noView,
      ),
    ),
  ).toEqual({ room: "Study", level: "Cool", bar: 0, status: "" });

  expect(
    cardValues(
      acDial.card(
        reading(
          {
            roomName: "Study",
            mode: "cool",
            targetTemperature: 23,
            maxTemperature: 30,
            temperatureStep: 1,
          },
          "stale",
        ),
        noView,
      ),
    ),
  ).toEqual({ room: "Study", level: "23°C", bar: 50, status: "Offline" });

  expect(cardValues(acDial.card({ kind: "unread" }, noView))).toEqual({
    room: "AC",
    level: "",
    bar: 0,
    status: "",
  });

  expect(cardValues(acDial.card({ kind: "failing" }, noView))).toEqual({
    room: "AC",
    level: "Offline",
    bar: 0,
    status: "Offline",
  });
});

test("view saves nothing and Hints describe Turn and press", () => {
  expect(acDial.view.parse({ anything: true })).toEqual(noView);
  expect(acDial.view.save(noView)).toEqual({});
  expect(acDial.hints).toEqual({
    turn: "Adjust target temperature",
    press: "Switch cooling on or off",
    touch: "No action",
    longTouch: "No action",
  });
});
