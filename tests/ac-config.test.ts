import { expect, setDefaultTimeout, test } from "bun:test";
import { rmSync } from "node:fs";
import { join } from "node:path";
import { parseAcDialConfig } from "../src/ac-config.ts";
import { parseLightDialSetting } from "../src/light-setting.ts";
import {
  invokeCli,
  parseEnvelope,
  writeLightSetting,
} from "./support/fake-home-assistant.ts";
import { testFolder } from "./support/test-folder.ts";

const cli = join(import.meta.dir, "../src/cli.ts");

setDefaultTimeout(30_000);

const baseSetting = {
  homeAssistantUrl: "http://127.0.0.1:8123",
  tokenReference: "op://example-vault/example-item/credential",
  tokenWrapper: "/example/bin/with-one-password-token",
  roomName: "Study",
  roomLights: ["light.example_lamp"],
};

test("missing airConditioner returns missingEntity refusal while Light dial setting still parses", () => {
  const raw = JSON.stringify(baseSetting);
  expect(parseLightDialSetting(raw).ok).toBe(true);
  expect(parseAcDialConfig(raw)).toEqual({
    ok: false,
    kind: "missingEntity",
    reason: "airConditioner is not set in light-dial.json.",
  });
});

test("valid airConditioner parses alongside roomLights", () => {
  const parsed = parseAcDialConfig(
    JSON.stringify({ ...baseSetting, airConditioner: "climate.study_ac" }),
  );
  expect(parsed.ok).toBe(true);
  expect(parsed.ok ? parsed.config.airConditioner.value : undefined).toBe(
    "climate.study_ac",
  );
});

test("invalid airConditioner entity id is refused as invalid setting", () => {
  const parsed = parseAcDialConfig(
    JSON.stringify({ ...baseSetting, airConditioner: "light.study_ac" }),
  );
  expect(parsed).toEqual({
    ok: false,
    kind: "config",
    reason: "airConditioner must be a climate entity id.",
  });
});

test("ac read refuses missing airConditioner with DOMAIN_AC_ENTITY_MISSING and repair guidance", async () => {
  const folder = testFolder("ac-missing-entity-");
  try {
    writeLightSetting(folder, baseSetting);
    const ran = await invokeCli(
      cli,
      { XDG_CONFIG_HOME: folder, XDG_STATE_HOME: folder },
      "ac",
      "read",
      "--json",
    );
    expect(ran.exitCode, `${ran.stderr}${ran.stdout}`).toBe(3);
    const envelope = parseEnvelope(ran.stdout);
    expect(envelope).toMatchObject({
      commandIdentity: "streamdeck-playground.ac-read",
      causeCode: "DOMAIN_AC_ENTITY_MISSING",
      outcome: "refused",
      data: null,
    });
    expect(String(envelope.repairAction)).toContain("airConditioner");
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
});
