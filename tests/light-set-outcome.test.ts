import { expect, setDefaultTimeout, test } from "bun:test";
import { existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import {
  closedPortUrl,
  invokeCli,
  makeFakeWrapper,
  parseEnvelope,
  startFakeHomeAssistant,
  writeLightSetting,
} from "./support/fake-home-assistant.ts";
import type { FakeHomeAssistant } from "./support/fake-home-assistant.ts";
import { shouldSkipLoopback } from "./support/loopback-connect-probe.ts";
import { testFolder } from "./support/test-folder.ts";

const cli = join(import.meta.dir, "../src/cli.ts");

setDefaultTimeout(30_000);

const skipLoopback = await shouldSkipLoopback();
const loopbackTest = skipLoopback ? test.skip : test;

const roomLights = ["light.example_lamp", "light.example_desk"];

const afterSending: ReadonlyArray<
  readonly [string, (ha: FakeHomeAssistant) => Promise<string> | string]
> = [
  ["Home Assistant is unreachable", () => closedPortUrl()],
  [
    "Home Assistant refuses the request",
    (ha) => {
      ha.setFailStatus(401);
      return ha.url;
    },
  ],
  [
    "Home Assistant never answers, so the client times out",
    (ha) => {
      ha.setSilentTurnOn(true);
      return ha.url;
    },
  ],
];

async function setAfterSending(
  arrange: (ha: FakeHomeAssistant) => Promise<string> | string,
) {
  const folder = testFolder("light-set-unknown-");
  const ha = startFakeHomeAssistant({
    "light.example_lamp": { state: "on", brightness: 102 },
    "light.example_desk": { state: "on", brightness: 102 },
  });
  try {
    const wrapper = makeFakeWrapper(folder, 'printf "fake-token-set\\n"');
    writeLightSetting(folder, {
      homeAssistantUrl: await arrange(ha),
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: wrapper,
      roomName: "Study",
      roomLights,
    });
    const ran = await invokeCli(
      cli,
      { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
      "light",
      "set",
      "--brightness",
      "40",
      "--json",
    );
    return {
      exitCode: ran.exitCode,
      stdout: ran.stdout,
      stderr: ran.stderr,
      result: parseEnvelope(ran.stdout),
    };
  } finally {
    ha.close();
    rmSync(folder, { recursive: true, force: true });
  }
}

loopbackTest(
  "a set that fails after sending is an unknown outcome that names no light",
  async () => {
    for (const [, arrange] of afterSending) {
      const { exitCode, stdout, stderr, result } =
        await setAfterSending(arrange);
      expect(exitCode, `${stderr}${stdout}`).toBe(3);
      expect(result).toMatchObject({
        commandIdentity: "streamdeck-playground.light-set",
        outcome: "failed",
        transactionState: "unknown",
        data: null,
        effects: {
          completed: [],
          remaining: [],
          uncertain: ["light.state"],
          inventoryComplete: true,
        },
      });
      expect(String(result.message)).toContain("the Room lights");
      for (const light of roomLights) {
        expect(stdout).not.toContain(light);
      }
      expect(result.handoff).toMatchObject({
        inspect: [
          {
            kind: "command",
            command: "streamdeck-playground.light-read",
            args: [],
          },
          { kind: "instruction" },
        ],
      });
      expect(JSON.stringify(result.handoff)).toContain("Read the lights again");
    }
  },
);

loopbackTest("a set that fails before sending is unchanged", async () => {
  const folder = testFolder("light-set-unchanged-");
  const ha = startFakeHomeAssistant({
    "light.example_lamp": { state: "on", brightness: 102 },
  });
  try {
    const wrapper = makeFakeWrapper(folder, "exit 1");
    writeLightSetting(folder, {
      homeAssistantUrl: ha.url,
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: wrapper,
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    });
    const ran = await invokeCli(
      cli,
      { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
      "light",
      "set",
      "--brightness",
      "40",
      "--json",
    );
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(parseEnvelope(ran.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.light-set",
      causeCode: "DOMAIN_LIGHT_TOKEN_UNAVAILABLE",
      outcome: "refused",
      transactionState: "unchanged",
      effects: {
        completed: [],
        remaining: [],
        uncertain: [],
        inventoryComplete: true,
      },
    });
    expect(ha.turnOnCalls).toEqual([]);
  } finally {
    ha.close();
    rmSync(folder, { recursive: true, force: true });
  }
});

loopbackTest(
  "a set after an unknown outcome runs again instead of being blocked",
  async () => {
    const folder = testFolder("light-set-again-");
    const ha = startFakeHomeAssistant({
      "light.example_lamp": { state: "on", brightness: 102 },
    });
    const environment = { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder };
    const setting = {
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: makeFakeWrapper(folder, 'printf "fake-token-again\\n"'),
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    };
    try {
      writeLightSetting(folder, {
        ...setting,
        homeAssistantUrl: await closedPortUrl(),
      });
      const first = await invokeCli(
        cli,
        environment,
        "light",
        "set",
        "--brightness",
        "40",
        "--json",
      );
      expect(parseEnvelope(first.stdout)).toMatchObject({
        causeCode: "DOMAIN_LIGHT_SET_UNCONFIRMED",
        transactionState: "unknown",
      });

      writeLightSetting(folder, { ...setting, homeAssistantUrl: ha.url });
      const second = await invokeCli(
        cli,
        environment,
        "light",
        "set",
        "--brightness",
        "40",
        "--json",
      );
      expect(second.exitCode, `${second.stderr}${second.stdout}`).toBe(0);
      expect(parseEnvelope(second.stdout)).toMatchObject({
        causeCode: "SUCCESS_COMPLETED",
        transactionState: "completed",
      });
      expect(ha.turnOnCalls).toEqual([
        { entity_id: ["light.example_lamp"], brightness_pct: 40 },
      ]);
    } finally {
      ha.close();
      rmSync(folder, { recursive: true, force: true });
    }
  },
);

test("a set with no state home stops before it asks 1Password for the token", async () => {
  const folder = testFolder("light-set-no-state-");
  try {
    const tokenAsked = join(folder, "token-asked");
    const wrapper = makeFakeWrapper(
      folder,
      `printf asked > "${tokenAsked}"\nprintf "fake-token-none\\n"`,
    );
    writeLightSetting(folder, {
      homeAssistantUrl: "http://127.0.0.1:8123",
      tokenReference: "op://example-vault/example-item/credential",
      tokenWrapper: wrapper,
      roomName: "Study",
      roomLights: ["light.example_lamp"],
    });
    const ran = await invokeCli(
      cli,
      { XDG_CONFIG_HOME: folder },
      "light",
      "set",
      "--brightness",
      "40",
      "--json",
    );
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    expect(parseEnvelope(ran.stdout)).toMatchObject({
      commandIdentity: "streamdeck-playground.light-set",
      causeCode: "DOMAIN_LIGHT_SET_UNAVAILABLE",
      transactionState: "unchanged",
    });
    expect(existsSync(tokenAsked)).toBe(false);
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
