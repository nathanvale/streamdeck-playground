import { expect, test } from "bun:test";
import {
  lightSetCompletedMessage,
  lightSetEffect,
  lightSetEffects,
  lightSetFacts,
  lightSetUnconfirmedMessage,
  parseLightSetRequest,
} from "../src/light-set-request.ts";
import type { LightSetRequest } from "../src/light-set-request.ts";
import { brightnessPercent } from "../src/light-brands.ts";
import type { BrightnessPercent } from "../src/light-brands.ts";

function mustPercent(value: number): BrightnessPercent {
  const result = brightnessPercent(value);
  if (!result.ok) throw new Error(`invalid percent: ${String(value)}`);
  return result.value;
}

function remainingEffectsAfter(request: LightSetRequest): readonly string[] {
  const recorded = lightSetEffect(request);
  return lightSetEffects.filter((effect) => effect !== recorded);
}

test("every light set request records the sole declared effect and leaves no remaining effects", () => {
  const requests: readonly LightSetRequest[] = [
    { kind: "brightness", brightness: mustPercent(1) },
    { kind: "brightness", brightness: mustPercent(45) },
    { kind: "brightness", brightness: mustPercent(100) },
    { kind: "power", power: "on" },
    { kind: "power", power: "off" },
  ];
  expect(lightSetEffects).toEqual(["light.state"]);
  for (const request of requests) {
    expect(lightSetEffect(request)).toBe("light.state");
    expect(remainingEffectsAfter(request)).toEqual([]);
  }
});

test("property: every valid brightness percentage and power mode parses and leaves zero remaining effects", () => {
  for (let level = 1; level <= 100; level += 1) {
    const parsed = parseLightSetRequest(level, undefined);
    expect(parsed).toEqual({
      kind: "brightness",
      brightness: mustPercent(level),
    });
    if (parsed !== undefined) {
      expect(remainingEffectsAfter(parsed)).toEqual([]);
    }
  }
  for (const power of ["on", "off"] as const) {
    const parsed = parseLightSetRequest(undefined, power);
    expect(parsed).toEqual({ kind: "power", power });
    if (parsed !== undefined) {
      expect(remainingEffectsAfter(parsed)).toEqual([]);
    }
  }
});

test("parseLightSetRequest refuses neither, both, out-of-range brightness, and unknown power", () => {
  expect(parseLightSetRequest(undefined, undefined)).toBeUndefined();
  expect(parseLightSetRequest(50, "on")).toBeUndefined();
  expect(parseLightSetRequest(50, "off")).toBeUndefined();
  expect(parseLightSetRequest(0, undefined)).toBeUndefined();
  expect(parseLightSetRequest(101, undefined)).toBeUndefined();
  expect(parseLightSetRequest(undefined, "dim")).toBeUndefined();
});

test("lightSetFacts and messages match each request kind without naming lights", () => {
  const brightness: LightSetRequest = {
    kind: "brightness",
    brightness: mustPercent(40),
  };
  const on: LightSetRequest = { kind: "power", power: "on" };
  const off: LightSetRequest = { kind: "power", power: "off" };

  expect(lightSetFacts("Study", brightness)).toEqual({
    roomName: "Study",
    brightnessPercent: 40,
  });
  expect(lightSetFacts("Study", on)).toEqual({
    roomName: "Study",
    power: "on",
  });
  expect(lightSetFacts("Study", off)).toEqual({
    roomName: "Study",
    power: "off",
  });

  expect(lightSetCompletedMessage(brightness)).toBe("Set brightness to 40%.");
  expect(lightSetCompletedMessage(on)).toBe("Switched the Room lights on.");
  expect(lightSetCompletedMessage(off)).toBe("Switched the Room lights off.");

  expect(lightSetUnconfirmedMessage(brightness, "refused the request")).toBe(
    "Sent brightness 40% to the Room lights; Home Assistant refused the request, so the outcome is unknown.",
  );
  expect(lightSetUnconfirmedMessage(off, "refused the request")).toBe(
    "Sent off to the Room lights; Home Assistant refused the request, so the outcome is unknown.",
  );
});
