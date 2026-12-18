import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  closedPortUrl,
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
  "light read returns on and off states and rounded mean across multiple lights",
  async () => {
    const folder = testFolder("light-read-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 128 },
      "light.example_desk": { state: "on", brightness: 255 },
      "light.example_floor": { state: "off", brightness: 0 },
    });
    try {
      const wrapper = makeFakeWrapper(
        folder,
        'printf "fake-token-study-999\\n"',
      );
      writeLightSetting(folder, {
        homeAssistantUrl: ha.url,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: [
          "light.example_lamp",
          "light.example_desk",
          "light.example_floor",
        ],
      });

      const readOn = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "read",
        "--json",
      );
      expect({ exitCode: readOn.exitCode, stderr: readOn.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(parseEnvelope(readOn.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "SUCCESS_UNCHANGED",
        data: { roomName: "Study", power: "on", brightnessPercent: 75 },
      });
      expect(ha.authHeaders).toEqual([
        "Bearer fake-token-study-999",
        "Bearer fake-token-study-999",
        "Bearer fake-token-study-999",
      ]);

      ha.lights.set("light.example_lamp", { state: "off", brightness: 0 });
      ha.lights.set("light.example_desk", { state: "off", brightness: 0 });
      const readOff = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "read",
        "--json",
      );
      expect(readOff.exitCode, `${readOff.stderr}${readOff.stdout}`).toBe(0);
      expect(parseEnvelope(readOff.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "SUCCESS_UNCHANGED",
        data: { roomName: "Study", power: "off" },
      });
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

loopbackTest(
  "a plain light read gives guidance that does not assume a set happened",
  async () => {
    const folder = testFolder("light-read-guidance-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 128 },
    });
    try {
      writeLightSetting(
        folder,
        studySetting(
          ha.url,
          makeFakeWrapper(folder, 'printf "fake-token-guidance\\n"'),
        ),
      );
      const read = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "read",
        "--json",
      );
      expect(read.exitCode, `${read.stderr}${read.stdout}`).toBe(0);
      const parsed: unknown = JSON.parse(read.stdout);
      const result: unknown =
        typeof parsed === "object" && parsed !== null
          ? Reflect.get(parsed, "result")
          : undefined;
      expect(result).toMatchObject({
        next: {
          kind: "instruction",
          text: "If the level is not the one wanted, run light set with the brightness wanted.",
        },
      });
      expect(read.stdout).not.toContain("that was set");
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

loopbackTest(
  "light set steps up and down by calling light.turn_on for every configured light and prints the new state",
  async () => {
    const folder = testFolder("light-set-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 102 },
      "light.example_desk": { state: "on", brightness: 102 },
    });
    try {
      const wrapper = makeFakeWrapper(folder, 'printf "fake-token-set-777\\n"');
      writeLightSetting(folder, {
        homeAssistantUrl: ha.url,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: ["light.example_lamp", "light.example_desk"],
      });

      const up = await invokeLight(
        { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
        "light",
        "set",
        "--brightness",
        "45",
        "--json",
      );
      expect({ exitCode: up.exitCode, stderr: up.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(parseEnvelope(up.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "SUCCESS_COMPLETED",
        data: { roomName: "Study", power: "on", brightnessPercent: 45 },
      });

      const down = await invokeLight(
        { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
        "light",
        "set",
        "--brightness",
        "35",
        "--json",
      );
      expect(down.exitCode, `${down.stderr}${down.stdout}`).toBe(0);
      expect(parseEnvelope(down.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "SUCCESS_COMPLETED",
        data: { roomName: "Study", power: "on", brightnessPercent: 35 },
      });
      expect(ha.turnOnCalls).toEqual([
        {
          entity_id: ["light.example_lamp", "light.example_desk"],
          brightness_pct: 45,
        },
        {
          entity_id: ["light.example_lamp", "light.example_desk"],
          brightness_pct: 35,
        },
      ]);
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

test("light read and light set refuse when the local setting is missing, naming the repair", async () => {
  const folder = testFolder("light-missing-setting-");
  try {
    const readRes = await invokeLight(
      { XDG_CONFIG_HOME: folder },
      "light",
      "read",
      "--json",
    );
    expect(readRes.exitCode, `${readRes.stderr}${readRes.stdout}`).toBe(3);
    expect(parseEnvelope(readRes.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.light-read",
      causeCode: "DOMAIN_LIGHT_SETTING_MISSING",
      outcome: "refused",
      data: null,
    });
    expect(String(parseEnvelope(readRes.stdout).repairAction)).toContain(
      "light-dial.json",
    );

    const setRes = await invokeLight(
      { XDG_CONFIG_HOME: folder },
      "light",
      "set",
      "--brightness",
      "50",
      "--json",
    );
    expect(setRes.exitCode, `${setRes.stderr}${setRes.stdout}`).toBe(3);
    expect(parseEnvelope(setRes.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.light-set",
      causeCode: "DOMAIN_LIGHT_SETTING_MISSING",
      outcome: "refused",
      data: null,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

test("light read refuses when the token wrapper fails or prints nothing, naming the repair", async () => {
  const folder = testFolder("light-missing-token-");
  try {
    const wrapper = makeFakeWrapper(folder, "exit 1");
    writeLightSetting(folder, {
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: wrapper,
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    });
    const ran = await invokeLight(
      { XDG_CONFIG_HOME: folder },
      "light",
      "read",
      "--json",
    );
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    const result = parseEnvelope(ran.stdout);
    expect(result).toMatchObject({
      commandIdentity: "streamdeck-playground.light-read",
      causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
      outcome: "refused",
      data: null,
    });
    expect(String(result.repairAction)).toContain("1Password");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

loopbackTest(
  "light read refuses and light set is unconfirmed when Home Assistant returns an HTTP error",
  async () => {
    const folder = testFolder("light-refused-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 128 },
    });
    ha.setFailStatus(401);
    try {
      const wrapper = makeFakeWrapper(folder, 'printf "fake-token-401\\n"');
      writeLightSetting(folder, {
        homeAssistantUrl: ha.url,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: ["light.example_lamp"],
      });
      const readRes = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "read",
        "--json",
      );
      expect(readRes.exitCode, `${readRes.stderr}${readRes.stdout}`).toBe(3);
      expect(parseEnvelope(readRes.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_REFUSED",
        outcome: "refused",
        data: null,
      });

      const setRes = await invokeLight(
        { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
        "light",
        "set",
        "--brightness",
        "40",
        "--json",
      );
      expect(setRes.exitCode, `${setRes.stderr}${setRes.stdout}`).toBe(3);
      expect(parseEnvelope(setRes.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SET_UNCONFIRMED",
        outcome: "failed",
        data: null,
      });
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

loopbackTest(
  "light read refuses and light set is unconfirmed when Home Assistant is unreachable on a closed port, never printing a state",
  async () => {
    const folder = testFolder("light-unreachable-");
    const closedUrl = await closedPortUrl();
    try {
      const wrapper = makeFakeWrapper(folder, 'printf "fake-token-closed\\n"');
      writeLightSetting(folder, {
        homeAssistantUrl: closedUrl,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: ["light.example_lamp"],
      });
      const readRes = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "read",
        "--json",
      );
      expect(readRes.exitCode, `${readRes.stderr}${readRes.stdout}`).toBe(3);
      expect(parseEnvelope(readRes.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_UNREACHABLE",
        outcome: "refused",
        data: null,
      });

      const setRes = await invokeLight(
        { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
        "light",
        "set",
        "--brightness",
        "40",
        "--json",
      );
      expect(setRes.exitCode, `${setRes.stderr}${setRes.stdout}`).toBe(3);
      expect(parseEnvelope(setRes.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_SET_UNCONFIRMED",
        outcome: "failed",
        data: null,
      });
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

test("light set refuses out-of-range brightness values at the CLI input boundary", async () => {
  const folder = testFolder("light-bounds-");
  try {
    const low = await invokeLight(
      { XDG_CONFIG_HOME: folder },
      "light",
      "set",
      "--brightness",
      "0",
      "--json",
    );
    expect(low.exitCode, `${low.stderr}${low.stdout}`).toBe(2);
    const high = await invokeLight(
      { XDG_CONFIG_HOME: folder },
      "light",
      "set",
      "--brightness",
      "101",
      "--json",
    );
    expect(high.exitCode, `${high.stderr}${high.stdout}`).toBe(2);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

function studySetting(homeAssistantUrl: string, tokenWrapper: string) {
  return {
    homeAssistantUrl,
    tokenReference: "op://example-vault/example-item/credential",
    tokenWrapper,
    roomName: "Study",
    roomLights: ["light.example_lamp"],
  };
}

loopbackTest(
  "light read falls back to HOME/.config when XDG_CONFIG_HOME is unset",
  async () => {
    const home = testFolder("light-home-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 1 },
    });
    try {
      const wrapper = makeFakeWrapper(home, 'printf "fake-token-home\\n"');
      writeLightSetting(join(home, ".config"), studySetting(ha.url, wrapper));
      const readRes = await invokeLight(
        { HOME: home },
        "light",
        "read",
        "--json",
      );
      expect(readRes.exitCode, `${readRes.stderr}${readRes.stdout}`).toBe(0);
      expect(parseEnvelope(readRes.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "SUCCESS_UNCHANGED",
        data: { roomName: "Study", power: "on", brightnessPercent: 1 },
      });
    } finally {
      ha.close();
      rmSync(home, { recursive: true, force: true });
    }
  },
);

test("light read refuses a setting file containing invalid UTF-8 bytes", async () => {
  const folder = testFolder("light-utf8-");
  try {
    const path = writeLightSetting(folder, {});
    const encoder = new TextEncoder();
    const prefix = encoder.encode(
      '{"homeAssistantUrl":"http://ha.example:8123","tokenReference":"op://example-vault/example-item/credential","tokenWrapper":"/example/bin/with-one-password-token","roomName":"Study',
    );
    const suffix = encoder.encode('","roomLights":["light.example_lamp"]}');
    writeFileSync(path, new Uint8Array([...prefix, 0xff, ...suffix]), {
      mode: 0o600,
    });
    const ran = await invokeLight(
      { XDG_CONFIG_HOME: folder },
      "light",
      "read",
      "--json",
    );
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(parseEnvelope(ran.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.light-read",
      causeCode: "DOMAIN_LIGHT_SETTING_INVALID",
      outcome: "refused",
      data: null,
    });
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});

loopbackTest(
  "light read accepts a setting file with one UTF-8 BOM",
  async () => {
    const folder = testFolder("light-bom-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 128 },
    });
    try {
      const wrapper = makeFakeWrapper(folder, 'printf "fake-light-token\\n"');
      const setting = studySetting(ha.url, wrapper);
      const path = writeLightSetting(folder, setting);
      const env = { XDG_CONFIG_HOME: folder };
      const plain = await invokeLight(env, "light", "read", "--json");
      const bytes = new TextEncoder().encode(JSON.stringify(setting));
      writeFileSync(path, new Uint8Array([0xef, 0xbb, 0xbf, ...bytes]), {
        mode: 0o600,
      });
      const bom = await invokeLight(env, "light", "read", "--json");
      expect([plain.exitCode, bom.exitCode]).toEqual([0, 0]);
      expect(parseEnvelope(bom.stdout)).toEqual(parseEnvelope(plain.stdout));
      expect(parseEnvelope(bom.stdout)).toMatchObject({
        causeCode: "SUCCESS_UNCHANGED",
        data: { roomName: "Study", power: "on", brightnessPercent: 50 },
      });
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);
