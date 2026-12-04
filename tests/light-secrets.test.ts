import { expect, setDefaultTimeout, test } from "bun:test";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { actionId, clicks } from "../plugin/brands.ts";
import { DialEngine } from "../plugin/dial-engine.ts";
import type { DeckActionCopy, DialEngineLog } from "../plugin/dial-engine.ts";
import type { LightCard } from "../plugin/light-card.ts";
import { lightConnector } from "../plugin/light-connector.ts";
import type { LightLog } from "../plugin/light-connector.ts";
import { lightCliRunner } from "../plugin/light-runtime.ts";
import { brightnessPercent } from "../src/light-brands.ts";
import { shouldSkipLoopback } from "./support/loopback-connect-probe.ts";
import { testFolder } from "./support/test-folder.ts";

setDefaultTimeout(30_000);

const cli = join(import.meta.dir, "../src/cli.ts");
const secretToken = "ha-secret-token-canary-987654321";
const secretLight = "light.canary_private_bedroom_lamp";

const skipLoopback = await shouldSkipLoopback();
const loopbackTest = skipLoopback ? test.skip : test;

async function scanOutputsOfASet(
  answerToTurnOn: number,
  expectedCause: string,
) {
  const folder = testFolder("light-secrets-");
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch(request) {
      const pathname = new URL(request.url).pathname;
      if (request.method === "GET" && pathname.startsWith("/api/states/")) {
        return Response.json({
          entity_id: secretLight,
          state: "on",
          attributes: { brightness: 128 },
        });
      }
      return Response.json([], { status: answerToTurnOn });
    },
  });
  const secretAddress = `http://127.0.0.1:${String(server.port)}`;
  try {
    const wrapper = join(folder, "with-one-password-token");
    writeFileSync(wrapper, `#!/bin/sh\nprintf "${secretToken}\\n"\n`);
    chmodSync(wrapper, 0o700);
    const settingDir = join(folder, "my-agent-dojo", "streamdeck-playground");
    mkdirSync(settingDir, { recursive: true, mode: 0o700 });
    writeFileSync(
      join(settingDir, "light-dial.json"),
      JSON.stringify({
        homeAssistantUrl: secretAddress,
        tokenReference: "op://example-vault/example-item/credential",
        tokenWrapper: wrapper,
        roomName: "Study",
        roomLights: [secretLight],
      }),
      { mode: 0o600 },
    );

    const cliOutputs: string[] = [];
    const cliRunsInFlight: Array<Promise<unknown>> = [];
    const runCli = async (
      command: string,
      args: ReadonlyArray<string>,
    ): Promise<{ stdout: string }> => {
      const child = Bun.spawn([command, ...args], {
        env: {
          PATH: process.env.PATH ?? "",
          XDG_CONFIG_HOME: folder,
          XDG_STATE_HOME: folder,
        },
        stdout: "pipe",
        stderr: "pipe",
      });
      const [stdout, stderr, exitCode] = await Promise.all([
        new Response(child.stdout).text(),
        new Response(child.stderr).text(),
        child.exited,
      ]);
      cliOutputs.push(stdout, stderr);
      if (exitCode !== 0 && stdout.trim() === "") {
        throw new Error(`exit-${String(exitCode)}`);
      }
      return { stdout };
    };
    const runner = lightCliRunner(process.execPath, cli, (command, args) => {
      const run = runCli(command, args);
      cliRunsInFlight.push(run);
      return run;
    });

    const logs: string[] = [];
    const saved: string[] = [];
    const log = (event: DialEngineLog | LightLog): void => {
      logs.push(JSON.stringify(event));
    };
    const engine = new DialEngine(
      { log, schedule: () => () => {} },
      lightConnector({
        read: runner.read,
        set: runner.set,
        log,
      }),
    );
    const id = actionId("dial-2");
    const delta = clicks(1);
    if (!id.ok || !delta.ok) throw new Error("invalid test brands");

    const copy: DeckActionCopy<LightCard> = {
      id: id.value,
      setFeedbackLayout: () => Promise.resolve(),
      setFeedback: () => Promise.resolve(),
      saveRemembered: (value) => {
        saved.push(value);
        return Promise.resolve();
      },
    };

    await engine.appear(copy);
    await engine.turn(id.value, delta.value);
    await Promise.allSettled(cliRunsInFlight);
    const target = brightnessPercent(55);
    if (!target.ok) throw new Error("invalid test brightness");
    await runner.set({
      roomName: "Study",
      power: "on",
      brightness: target.value,
    });
    engine.disappear(id.value);

    const combined = [...cliOutputs, ...logs, ...saved].join("\n");
    expect(combined).not.toContain(secretToken);
    expect(combined).not.toContain(secretAddress);
    expect(combined).not.toContain(secretLight);
    expect(saved).toEqual([]);
    expect(cliOutputs.join("\n")).toContain(expectedCause);
  } finally {
    void server.stop(true);
    rmSync(folder, { recursive: true, force: true });
  }
}

loopbackTest(
  "token, Home Assistant address, and light entity ids never appear in CLI output, plugin logs, or saved settings",
  () => scanOutputsOfASet(200, "SUCCESS_COMPLETED"),
);

loopbackTest(
  "token, Home Assistant address, and light entity ids stay out of the output of a set that Home Assistant answers with 500",
  () => scanOutputsOfASet(500, "DOMAIN_LIGHT_SET_UNCONFIRMED"),
);

test("the built plugin bundle and manifest hold no secrets, addresses, or real light names", async () => {
  const outDir = testFolder("light-bundle-");
  try {
    const built = await Bun.build({
      entrypoints: [resolve(import.meta.dir, "../plugin/plugin.ts")],
      target: "node",
      format: "esm",
      outdir: outDir,
      naming: "plugin.js",
      define: {
        "process.env.WIKI_DECK_BUN": JSON.stringify("/example/bin/bun"),
        "process.env.WIKI_DECK_CLI": JSON.stringify("/example/src/cli.ts"),
      },
    });
    expect(built.success).toBe(true);
    const bundleText = readFileSync(join(outDir, "plugin.js"), "utf8");
    const manifestText = readFileSync(
      resolve(
        import.meta.dir,
        "../plugin/com.example.wikideck.sdPlugin/manifest.json",
      ),
      "utf8",
    );
    const combined = `${bundleText}\n${manifestText}`;
    expect(combined).not.toContain("op://");
    expect(combined).not.toContain("Authorization");
    expect(combined).not.toContain("homeassistant.local");
    expect(combined).not.toContain("light.example_lamp");
  } finally {
    rmSync(outDir, { recursive: true, force: true });
  }
});
