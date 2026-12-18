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
import { parseLightDialSetting } from "../src/light-setting.ts";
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

test.each([
  ["not json", "not json"],
  [
    "relative tokenWrapper",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "invalid light entity id",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["switch.example_lamp"],
    }),
  ],
  [
    "homeAssistantUrl with a query",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123/?token=example",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "homeAssistantUrl with a fragment",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123/#example",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "homeAssistantUrl with a bare trailing question mark",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123/ha/?",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "homeAssistantUrl with a bare trailing hash",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123/ha/#",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
])(
  "light read refuses malformed setting (%s) with repair guidance",
  async (_label, rawText) => {
    const folder = testFolder("light-invalid-setting-");
    try {
      writeLightSetting(folder, {}, rawText);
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
  },
);

loopbackTest(
  "light read accepts a tokenReference containing spaces and passes it as one argument",
  async () => {
    const folder = testFolder("light-spaced-ref-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 128 },
    });
    try {
      const wrapper = makeFakeWrapper(
        folder,
        'if [ "$#" -eq 3 ] && [ "$1" = "op" ] && [ "$2" = "read" ] && [ "$3" = "op://Example Vault/Example Item/credential" ]; then printf "fake-token-spaced\\n"; else exit 1; fi',
      );
      writeLightSetting(folder, {
        homeAssistantUrl: ha.url,
        tokenReference: "  op://Example Vault/Example Item/credential  ",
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
      expect({ exitCode: readRes.exitCode, stderr: readRes.stderr }).toEqual({
        exitCode: 0,
        stderr: "",
      });
      expect(parseEnvelope(readRes.stdout)).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "SUCCESS_UNCHANGED",
        data: { roomName: "Study", power: "on", brightnessPercent: 50 },
      });
      expect(ha.authHeaders).toEqual(["Bearer fake-token-spaced"]);
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

test.each([
  [
    "missing tokenReference",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "tokenReference without op prefix",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "Example Item",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "non-op tokenReference",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "secret-literal",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "empty op prefix tokenReference",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "op://",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
  [
    "whitespace-only tokenReference",
    JSON.stringify({
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "   ",
      tokenWrapper: "/example/bin/with-one-password-token",
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    }),
  ],
])(
  "light read and light set refuse %s with DOMAIN_LIGHT_TOKEN_UNAVAILABLE and repair guidance",
  async (_label, rawText) => {
    const folder = testFolder("light-invalid-token-ref-");
    try {
      writeLightSetting(folder, {}, rawText);
      const readRes = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "read",
        "--json",
      );
      expect(readRes.exitCode, `${readRes.stderr}${readRes.stdout}`).toBe(3);
      const readEnvelope = parseEnvelope(readRes.stdout);
      expect(readEnvelope).toMatchObject({
        commandIdentity: "streamdeck-playground.light-read",
        causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
        outcome: "refused",
        data: null,
      });
      expect(String(readEnvelope.repairAction)).toContain("tokenReference");
      expect(String(readEnvelope.repairAction)).toContain("1Password");

      const setRes = await invokeLight(
        { XDG_CONFIG_HOME: folder },
        "light",
        "set",
        "--brightness",
        "50",
        "--json",
      );
      expect(setRes.exitCode, `${setRes.stderr}${setRes.stdout}`).toBe(3);
      const setEnvelope = parseEnvelope(setRes.stdout);
      expect(setEnvelope).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
        outcome: "refused",
        data: null,
      });
      expect(String(setEnvelope.repairAction)).toContain("tokenReference");
      expect(String(setEnvelope.repairAction)).toContain("1Password");
    } finally {
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

test.each([
  ["a plain base URL", "http://ha.example:8123", "http://ha.example:8123"],
  [
    "a reverse-proxy path prefix",
    "http://ha.example:8123/ha/",
    "http://ha.example:8123/ha",
  ],
])(
  "the setting keeps %s as the Home Assistant base URL",
  (_label, homeAssistantUrl, expected) => {
    const parsed = parseLightDialSetting(
      JSON.stringify({
        homeAssistantUrl,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: "/example/bin/with-one-password-token",
        roomName: "Study",
        roomLights: ["light.example_lamp"],
      }),
    );
    expect(parsed.ok).toBe(true);
    expect(parsed.ok ? parsed.setting.homeAssistantUrl : undefined).toBe(
      expected,
    );
  },
);
