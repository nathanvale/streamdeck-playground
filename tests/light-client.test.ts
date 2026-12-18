import { expect, test } from "bun:test";
import { lightEntityId } from "../src/light-brands.ts";
import {
  readRoomLights,
  turnRoomLightsOff,
  turnRoomLightsOn,
} from "../src/light-client.ts";
import type { LightDialSetting } from "../src/light-setting.ts";
import { startFakeHomeAssistant } from "./support/fake-home-assistant.ts";
import { shouldSkipLoopback } from "./support/loopback-connect-probe.ts";

const skipLoopback = await shouldSkipLoopback();
const loopbackTest = skipLoopback ? test.skip : test;

function mustEntity(value: string) {
  const result = lightEntityId(value);
  if (!result.ok) throw new Error(`invalid entity: ${value}`);
  return result.value;
}

loopbackTest(
  "turnRoomLightsOff calls light.turn_off and turnRoomLightsOn calls plain light.turn_on with no brightness or colour and reads back",
  async () => {
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 153 },
      "light.example_desk": { state: "on", brightness: 153 },
    });
    const setting: LightDialSetting = {
      homeAssistantUrl: ha.url,
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: [
        mustEntity("light.example_lamp"),
        mustEntity("light.example_desk"),
      ],
    };
    try {
      const off = await turnRoomLightsOff(setting, "fake-token");
      expect(off).toEqual({
        ok: true,
        output: { roomName: "Study", power: "off" },
      });
      expect(ha.turnOffCalls).toEqual([
        { entity_id: ["light.example_lamp", "light.example_desk"] },
      ]);

      const on = await turnRoomLightsOn(setting, "fake-token");
      expect(on).toEqual({
        ok: true,
        output: { roomName: "Study", power: "on", brightnessPercent: 60 },
      });
      expect(ha.turnOnPayloads).toEqual([
        { entity_id: ["light.example_lamp", "light.example_desk"] },
      ]);
    } finally {
      ha.close();
    }
  },
);

test("readRoomLights refuses a response containing invalid UTF-8 bytes", async () => {
  const setting: LightDialSetting = {
    homeAssistantUrl: "http://ha.example:8123",
    tokenReference: "op://example-vault/example-item/credential",
    tokenWrapper: "/example/bin/with-one-password-token",
    roomName: "Study",
    roomLights: [mustEntity("light.example_lamp")],
  };
  const encoder = new TextEncoder();
  const prefix = encoder.encode(
    '{"state":"off","attributes":{"friendly_name":"Lamp',
  );
  const suffix = encoder.encode('"}}');
  const bytes = new Uint8Array([...prefix, 0xff, ...suffix]);
  const result = await readRoomLights(setting, "fake-token", () =>
    Promise.resolve(new Response(bytes, { status: 200 })),
  );
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected-refusal");
  expect(result.kind).toBe("refused");
  expect(result.cause).toBeInstanceOf(TypeError);
});

test("readRoomLights accepts a response starting with one UTF-8 byte-order mark", async () => {
  const setting: LightDialSetting = {
    homeAssistantUrl: "http://ha.example:8123",
    tokenReference: "op://example-vault/example-item/credential",
    tokenWrapper: "/example/bin/with-one-password-token",
    roomName: "Study",
    roomLights: [mustEntity("light.example_lamp")],
  };
  const body = new TextEncoder().encode(
    '{"state":"on","attributes":{"brightness":153}}',
  );
  const bomBody = new Uint8Array([0xef, 0xbb, 0xbf, ...body]);
  const plainResult = await readRoomLights(setting, "fake-token", () =>
    Promise.resolve(new Response(body, { status: 200 })),
  );
  const bomResult = await readRoomLights(setting, "fake-token", () =>
    Promise.resolve(new Response(bomBody, { status: 200 })),
  );
  expect(bomResult).toEqual(plainResult);
  expect(bomResult).toEqual({
    ok: true,
    output: { roomName: "Study", power: "on", brightnessPercent: 60 },
  });
});

test("readRoomLights refuses a response starting with two UTF-8 byte-order marks", async () => {
  const setting: LightDialSetting = {
    homeAssistantUrl: "http://ha.example:8123",
    tokenReference: "op://example-vault/example-item/credential",
    tokenWrapper: "/example/bin/with-one-password-token",
    roomName: "Study",
    roomLights: [mustEntity("light.example_lamp")],
  };
  const body = new TextEncoder().encode(
    '{"state":"on","attributes":{"brightness":153}}',
  );
  const doubleBomBody = new Uint8Array([
    0xef,
    0xbb,
    0xbf,
    0xef,
    0xbb,
    0xbf,
    ...body,
  ]);
  const result = await readRoomLights(setting, "fake-token", () =>
    Promise.resolve(new Response(doubleBomBody, { status: 200 })),
  );
  expect(result.ok).toBe(false);
  if (result.ok) throw new Error("expected-refusal");
  expect(result.kind).toBe("refused");
  expect(result.cause).toBeInstanceOf(SyntaxError);
});
