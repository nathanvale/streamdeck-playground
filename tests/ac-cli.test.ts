import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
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

const skipLoopback = await shouldSkipLoopback();
const loopbackTest = skipLoopback ? test.skip : test;

loopbackTest(
  "ac read and ac set switch cooling mode and set target temperature through Home Assistant",
  async () => {
    const folder = testFolder("ac-cli-");
    const ha = startFakeHomeAssistant(
      { "light.example_lamp": { state: "on", brightness: 128 } },
      {
        "climate.study_ac": {
          state: "off",
          temperature: 23,
          maxTemp: 30,
          targetTempStep: 0.5,
        },
      },
    );
    try {
      const wrapper = makeFakeWrapper(folder, 'printf "fake-ac-token\\n"');
      writeLightSetting(folder, {
        homeAssistantUrl: ha.url,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: ["light.example_lamp"],
        airConditioner: "climate.study_ac",
      });
      const env = { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder };

      const initial = await invokeCli(cli, env, "ac", "read", "--json");
      expect(initial.exitCode, `${initial.stderr}${initial.stdout}`).toBe(0);
      expect(parseEnvelope(initial.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "SUCCESS_UNCHANGED",
        data: {
          roomName: "Study",
          mode: "off",
          maxTemperature: 30,
          temperatureStep: 0.5,
        },
      });

      const cool = await invokeCli(
        cli,
        env,
        "ac",
        "set",
        "--mode",
        "cool",
        "--json",
      );
      expect(cool.exitCode, `${cool.stderr}${cool.stdout}`).toBe(0);
      expect(parseEnvelope(cool.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "SUCCESS_COMPLETED",
        transactionState: "completed",
        data: {
          roomName: "Study",
          mode: "cool",
          targetTemperature: 23,
          maxTemperature: 30,
          temperatureStep: 0.5,
        },
      });
      expect(ha.hvacModeCalls).toEqual([
        { entity_id: "climate.study_ac", hvac_mode: "cool" },
      ]);

      const temp = await invokeCli(
        cli,
        env,
        "ac",
        "set",
        "--temperature",
        "21.5",
        "--json",
      );
      expect(temp.exitCode, `${temp.stderr}${temp.stdout}`).toBe(0);
      expect(parseEnvelope(temp.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "SUCCESS_COMPLETED",
        transactionState: "completed",
        data: {
          roomName: "Study",
          mode: "cool",
          targetTemperature: 21.5,
          maxTemperature: 30,
          temperatureStep: 0.5,
        },
      });
      expect(ha.setTemperatureCalls).toEqual([
        { entity_id: "climate.study_ac", temperature: 21.5 },
      ]);

      const off = await invokeCli(
        cli,
        env,
        "ac",
        "set",
        "--mode",
        "off",
        "--json",
      );
      expect(off.exitCode, `${off.stderr}${off.stdout}`).toBe(0);
      expect(parseEnvelope(off.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.ac-set",
        causeCode: "SUCCESS_COMPLETED",
        data: {
          roomName: "Study",
          mode: "off",
          maxTemperature: 30,
          temperatureStep: 0.5,
        },
      });
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

test("ac set refuses missing or combined --mode and --temperature options", async () => {
  const folder = testFolder("ac-set-refused-");
  try {
    const env = { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder };
    const neither = await invokeCli(cli, env, "ac", "set", "--json");
    expect(neither.exitCode, `${neither.stderr}${neither.stdout}`).toBe(3);
    expect(parseEnvelope(neither.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.ac-set",
      causeCode: "DOMAIN_AC_REFUSED",
      outcome: "refused",
    });

    const both = await invokeCli(
      cli,
      env,
      "ac",
      "set",
      "--mode",
      "cool",
      "--temperature",
      "22",
      "--json",
    );
    expect(both.exitCode, `${both.stderr}${both.stdout}`).toBe(3);
    expect(parseEnvelope(both.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.ac-set",
      causeCode: "DOMAIN_AC_REFUSED",
      outcome: "refused",
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("ac read refuses a setting file containing invalid UTF-8 bytes", async () => {
  const folder = testFolder("ac-utf8-");
  try {
    const path = writeLightSetting(folder, {});
    const encoder = new TextEncoder();
    const prefix = encoder.encode(
      '{"homeAssistantUrl":"http://ha.example:8123","tokenReference":"op://example-vault/example-item/credential","tokenWrapper":"/example/bin/with-one-password-token","roomName":"Study',
    );
    const suffix = encoder.encode('","airConditioner":"climate.study_ac"}');
    writeFileSync(path, new Uint8Array([...prefix, 0xff, ...suffix]), {
      mode: 0o600,
    });
    const ran = await invokeCli(
      cli,
      { XDG_CONFIG_HOME: folder },
      "ac",
      "read",
      "--json",
    );
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(parseEnvelope(ran.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.ac-read",
      causeCode: "DOMAIN_AC_SETTING_INVALID",
      outcome: "refused",
      data: null,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

loopbackTest(
  "ac read accepts a setting file starting with one UTF-8 byte-order mark",
  async () => {
    const plainFolder = testFolder("ac-plain-");
    const bomFolder = testFolder("ac-bom-");
    const ha = startFakeHomeAssistant(
      { "light.example_lamp": { state: "on", brightness: 128 } },
      {
        "climate.study_ac": {
          state: "cool",
          temperature: 22,
          maxTemp: 30,
          targetTempStep: 0.5,
        },
      },
    );
    try {
      const wrapper = makeFakeWrapper(plainFolder, 'printf "fake-ac-token\\n"');
      const setting = {
        homeAssistantUrl: ha.url,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: ["light.example_lamp"],
        airConditioner: "climate.study_ac",
      };
      writeLightSetting(plainFolder, setting);
      const bomPath = writeLightSetting(bomFolder, {});
      const encoded = new TextEncoder().encode(JSON.stringify(setting));
      writeFileSync(bomPath, new Uint8Array([0xef, 0xbb, 0xbf, ...encoded]), {
        mode: 0o600,
      });

      const plainRan = await invokeCli(
        cli,
        { XDG_CONFIG_HOME: plainFolder },
        "ac",
        "read",
        "--json",
      );
      const bomRan = await invokeCli(
        cli,
        { XDG_CONFIG_HOME: bomFolder },
        "ac",
        "read",
        "--json",
      );
      expect(plainRan.exitCode, `${plainRan.stderr}${plainRan.stdout}`).toBe(0);
      expect(bomRan.exitCode, `${bomRan.stderr}${bomRan.stdout}`).toBe(0);
      expect(parseEnvelope(bomRan.stdout)).toEqual(
        parseEnvelope(plainRan.stdout),
      );
      expect(parseEnvelope(bomRan.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.ac-read",
        causeCode: "SUCCESS_UNCHANGED",
        data: {
          roomName: "Study",
          mode: "cool",
          targetTemperature: 22,
          maxTemperature: 30,
          temperatureStep: 0.5,
        },
      });
    } finally {
      ha.close();
      rmSync(plainFolder, { recursive: true, force: true });
      rmSync(bomFolder, { recursive: true, force: true });
    }
  },
);
