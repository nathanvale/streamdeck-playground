import { expect, test } from "bun:test";
import {
  actionId,
  deckCore,
  deviceId,
  layoutKey,
  milliseconds,
  valueOrThrow,
} from "deck-kit";
import type {
  DeckLog,
  KeyRecipe,
  NoView,
  OpenOutcome,
  SharedReading,
  StripCard,
} from "deck-kit";
import { fakeClock, fakeSurface } from "deck-kit/testing";
import type { CliRun } from "../../plugin/connectors/cli-run.ts";
import type { CliOutcome } from "../../plugin/connectors/kernel-envelope.ts";
import { wikiDeckPlugs } from "../../plugin/plugs.ts";
import { lightDialId } from "../../plugin/recipes/light-dial.ts";
import {
  lightKey as lightKeyValue,
  lightKeyId,
} from "../../plugin/recipes/light-key.ts";
import type { LightKeyState } from "../../plugin/recipes/light-key.ts";

const lightKey: KeyRecipe<LightKeyState, NoView> = lightKeyValue;
const noView: NoView = { kind: "none" };
const levelKey = valueOrThrow(layoutKey("level"));
const barKey = valueOrThrow(layoutKey("bar"));
const openWorked: OpenOutcome = { kind: "opened" };

function reading(
  state: LightKeyState,
  freshness: "fresh" | "stale" = "fresh",
): SharedReading<LightKeyState> {
  return { kind: "read", state, freshness };
}

function textsOf(card: { readonly image: string }): Array<string> {
  return [...card.image.matchAll(/<text[^>]*>(.*?)<\/text>/g)].map(
    (match) => match[1] ?? "",
  );
}

function envelope(
  commandIdentity: string,
  data: Record<string, unknown>,
): CliOutcome {
  return {
    kind: "exited",
    stdout: JSON.stringify({
      result: {
        commandIdentity,
        causeCode: "SUCCESS_COMPLETED",
        outcome: "success",
        transactionState: "completed",
        data,
      },
    }),
  };
}

function lightDesk(initialBrightness: number): {
  readonly run: CliRun;
  readonly reads: () => number;
  readonly sets: () => ReadonlyArray<ReadonlyArray<string>>;
} {
  let power: "on" | "off" = "on";
  const rememberedBrightness = initialBrightness;
  let readCount = 0;
  const setCalls: Array<ReadonlyArray<string>> = [];

  const run: CliRun = (args) => {
    if (args[0] === "light" && args[1] === "read") {
      readCount += 1;
      const data =
        power === "on"
          ? {
              roomName: "Study",
              power: "on",
              brightnessPercent: rememberedBrightness,
            }
          : { roomName: "Study", power: "off" };
      return Promise.resolve(
        envelope("streamdeck-playground.light-read", data),
      );
    }
    if (args[0] === "light" && args[1] === "set") {
      setCalls.push([...args]);
      const powerFlag = args.indexOf("--power");
      const brightnessFlag = args.indexOf("--brightness");
      if (powerFlag >= 0 && args[powerFlag + 1] === "off") {
        power = "off";
        return Promise.resolve(
          envelope("streamdeck-playground.light-set", {
            roomName: "Study",
            power: "off",
          }),
        );
      }
      if (powerFlag >= 0 && args[powerFlag + 1] === "on") {
        power = "on";
        return Promise.resolve(
          envelope("streamdeck-playground.light-set", {
            roomName: "Study",
            power: "on",
            brightnessPercent: rememberedBrightness,
          }),
        );
      }
      if (brightnessFlag >= 0) {
        const level = Number(args[brightnessFlag + 1]);
        power = "on";
        return Promise.resolve(
          envelope("streamdeck-playground.light-set", {
            roomName: "Study",
            power: "on",
            brightnessPercent: level,
          }),
        );
      }
    }
    return Promise.reject(new Error(`Unexpected CLI call: ${args.join(" ")}`));
  };

  return {
    run,
    reads: () => readCount,
    sets: () => setCalls,
  };
}

function latestStrip(
  strips: ReadonlyArray<{ readonly card: StripCard }>,
): Record<string, string | number> {
  const last = strips.at(-1);
  if (last === undefined) throw new Error("No Strip card was drawn.");
  return Object.fromEntries(last.card.values.entries());
}

function latestKeyTexts(
  keys: ReadonlyArray<{ readonly card: { readonly image: string } }>,
): Array<string> {
  const last = keys.at(-1);
  if (last === undefined) throw new Error("No Key card was drawn.");
  return textsOf(last.card);
}

test("press switches off when on or restoring and restores when off", () => {
  const on: LightKeyState = { roomName: "Study", power: "on", brightness: 65 };
  const off: LightKeyState = { roomName: "Study", power: "off" };
  const restoring: LightKeyState = { roomName: "Study", power: "restoring" };

  expect(lightKey.press(on, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "off" },
  });
  expect(lightKey.press(restoring, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "off" },
  });
  expect(lightKey.press(off, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "restoring" },
  });
});

test("hold does nothing", () => {
  const states: ReadonlyArray<LightKeyState> = [
    { roomName: "Study", power: "on", brightness: 65 },
    { roomName: "Study", power: "off" },
    { roomName: "Study", power: "restoring" },
  ];

  for (const state of states)
    expect(lightKey.hold(state, noView)).toEqual({ kind: "none" });
});

test("property: press while on at any brightness from 1 to 100 sends off, and press while off sends restoring", () => {
  for (let brightness = 1; brightness <= 100; brightness += 1) {
    const on: LightKeyState = { roomName: "Study", power: "on", brightness };
    expect(lightKey.press(on, noView)).toEqual({
      kind: "send",
      target: { roomName: "Study", power: "off" },
    });
  }
  expect(lightKey.press({ roomName: "Study", power: "off" }, noView)).toEqual({
    kind: "send",
    target: { roomName: "Study", power: "restoring" },
  });
});

test("card shows room and level when on, Off when off, On when restoring, Offline when stale or failing, and Reading when unread", () => {
  expect(
    textsOf(
      lightKey.card(
        reading({ roomName: "Study", power: "on", brightness: 65 }),
        noView,
      ),
    ),
  ).toEqual(["Study", "65%"]);

  expect(
    textsOf(
      lightKey.card(reading({ roomName: "Study", power: "off" }), noView),
    ),
  ).toEqual(["Study", "Off"]);

  expect(
    textsOf(
      lightKey.card(reading({ roomName: "Study", power: "restoring" }), noView),
    ),
  ).toEqual(["Study", "On"]);

  expect(
    textsOf(
      lightKey.card(
        reading({ roomName: "Study", power: "on", brightness: 65 }, "stale"),
        noView,
      ),
    ),
  ).toEqual(["Study", "65%", "Offline"]);

  expect(textsOf(lightKey.card({ kind: "unread" }, noView))).toEqual([
    "Light",
    "Reading",
  ]);

  expect(textsOf(lightKey.card({ kind: "failing" }, noView))).toEqual([
    "Light",
    "Offline",
  ]);
});

test("view keeps no per-copy settings", () => {
  expect(lightKey.view.panel).toEqual({ kind: "none" });
  expect(lightKey.view.parse({ anything: true })).toEqual(noView);
  expect(lightKey.view.save(noView)).toEqual({});
});

test("press while on sends off, press while off restores as it was, and the Light dial strip agrees with zero extra reads", async () => {
  const desk = lightDesk(65);
  const clock = fakeClock();
  const surface = fakeSurface();
  const logs: Array<DeckLog> = [];
  const core = deckCore(
    {
      surface: surface.surface,
      open: () => Promise.resolve(openWorked),
      now: clock.now,
      schedule: clock.schedule,
      log: (entry) => {
        logs.push(entry);
      },
    },
    {
      holdAfter: valueOrThrow(milliseconds(500)),
      staleAfterFailures: 2,
    },
    wikiDeckPlugs(desk.run),
  );

  const device = valueOrThrow(deviceId("deck-1"));
  const dialCopy = valueOrThrow(actionId("light-dial-1"));
  const keyCopy = valueOrThrow(actionId("light-key-1"));

  await core.appear({ id: dialCopy, device, control: lightDialId, saved: {} });
  await core.appear({ id: keyCopy, device, control: lightKeyId, saved: {} });

  expect(desk.reads()).toBe(1);
  expect(latestStrip(surface.strips)).toEqual({
    room: "Study",
    level: "65%",
    bar: 65,
    status: "",
  });
  expect(latestKeyTexts(surface.keys)).toEqual(["Study", "65%"]);

  await core.input(keyCopy, { kind: "keyDown" });
  await clock.advance(100);
  await core.input(keyCopy, { kind: "keyUp" });

  expect(desk.sets().length).toBe(1);
  expect(desk.sets()[0]).toContain("--power");
  expect(desk.sets()[0]).toContain("off");
  expect(desk.reads()).toBe(1);
  expect(latestStrip(surface.strips)[levelKey]).toBe("Off");
  expect(latestStrip(surface.strips)[barKey]).toBe(0);
  expect(latestKeyTexts(surface.keys)).toEqual(["Study", "Off"]);

  await core.input(keyCopy, { kind: "keyDown" });
  await clock.advance(100);
  await core.input(keyCopy, { kind: "keyUp" });

  expect(desk.sets().length).toBe(2);
  expect(desk.sets()[1]).toContain("--power");
  expect(desk.sets()[1]).toContain("on");
  expect(desk.sets()[1]).not.toContain("--brightness");
  expect(desk.reads()).toBe(1);
  expect(latestStrip(surface.strips)).toEqual({
    room: "Study",
    level: "65%",
    bar: 65,
    status: "",
  });
  expect(latestKeyTexts(surface.keys)).toEqual(["Study", "65%"]);

  core.stop();
});

test("a Key hold on the Light key sends nothing while a Key press sends", async () => {
  const desk = lightDesk(65);
  const clock = fakeClock();
  const surface = fakeSurface();
  const core = deckCore(
    {
      surface: surface.surface,
      open: () => Promise.resolve(openWorked),
      now: clock.now,
      schedule: clock.schedule,
      log: () => undefined,
    },
    {
      holdAfter: valueOrThrow(milliseconds(500)),
      staleAfterFailures: 2,
    },
    wikiDeckPlugs(desk.run),
  );

  const device = valueOrThrow(deviceId("deck-1"));
  const keyCopy = valueOrThrow(actionId("light-key-1"));

  await core.appear({ id: keyCopy, device, control: lightKeyId, saved: {} });
  expect(desk.reads()).toBe(1);

  await core.input(keyCopy, { kind: "keyDown" });
  await clock.advance(500);
  await core.input(keyCopy, { kind: "keyUp" });
  expect(desk.sets().length).toBe(0);

  await core.input(keyCopy, { kind: "keyDown" });
  await clock.advance(100);
  await core.input(keyCopy, { kind: "keyUp" });
  expect(desk.sets().length).toBe(1);

  core.stop();
});
