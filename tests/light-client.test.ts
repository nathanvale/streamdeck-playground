import { expect, test } from "bun:test";
import { lightEntityId } from "../src/light-brands.ts";
import { turnRoomLightsOff, turnRoomLightsOn } from "../src/light-client.ts";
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
