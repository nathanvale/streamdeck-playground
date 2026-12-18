import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import {
  invokeCli,
  makeFakeWrapper,
  parseEnvelope,
  startFakeHomeAssistant,
  writeLightSetting,
} from "./support/fake-home-assistant.ts";
import { shouldSkipLoopback } from "./support/loopback-connect-probe.ts";
import { testFolder } from "./support/test-folder.ts";

const cli = join(import.meta.dir, "../src/cli.ts");

setDefaultTimeout(30_000);

const invokeLight = (
  env: Readonly<Record<string, string>>,
  ...argv: string[]
) => invokeCli(cli, env, ...argv);

const skipLoopback = await shouldSkipLoopback();
const loopbackTest = skipLoopback ? test.skip : test;

loopbackTest(
  "check 8: light set --power off calls light.turn_off and --power on calls plain light.turn_on with no brightness or colour",
  async () => {
    const folder = testFolder("light-set-power-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 153 },
      "light.example_desk": { state: "on", brightness: 153 },
    });
    try {
      writeLightSetting(folder, {
        homeAssistantUrl: ha.url,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: makeFakeWrapper(folder, 'printf "fake-token-power\\n"'),
        roomName: "Study",
        roomLights: ["light.example_lamp", "light.example_desk"],
      });
      const env = { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder };
      const off = await invokeLight(
        env,
        "light",
        "set",
        "--power",
        "off",
        "--json",
      );
      expect({ exitCode: off.exitCode, stderr: off.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(parseEnvelope(off.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "SUCCESS_COMPLETED",
        data: { roomName: "Study", power: "off" },
      });
      expect(ha.turnOffCalls).toEqual([
        { entity_id: ["light.example_lamp", "light.example_desk"] },
      ]);

      const on = await invokeLight(
        env,
        "light",
        "set",
        "--power",
        "on",
        "--json",
      );
      expect({ exitCode: on.exitCode, stderr: on.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(parseEnvelope(on.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "SUCCESS_COMPLETED",
        data: { roomName: "Study", power: "on", brightnessPercent: 60 },
      });
      expect(ha.turnOnPayloads).toEqual([
        { entity_id: ["light.example_lamp", "light.example_desk"] },
      ]);

      const neither = await invokeLight(env, "light", "set", "--json");
      expect(neither.exitCode, `${neither.stderr}${neither.stdout}`).toBe(3);
      expect(parseEnvelope(neither.stdout).causeCode).toBe(
        "DOMAIN_LIGHT_REFUSED",
      );
      const both = await invokeLight(
        env,
        "light",
        "set",
        "--brightness",
        "40",
        "--power",
        "off",
        "--json",
      );
      expect(both.exitCode, `${both.stderr}${both.stdout}`).toBe(3);
      expect(parseEnvelope(both.stdout).causeCode).toBe("DOMAIN_LIGHT_REFUSED");
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);
