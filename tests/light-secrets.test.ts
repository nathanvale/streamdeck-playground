import { expect, setDefaultTimeout, test } from "bun:test";
import {
  actionId,
  clicks,
  deckCore,
  deviceId,
  milliseconds,
  plug,
  valueOrThrow,
} from "deck-kit";
import type { DeckLog } from "deck-kit";
import { fakeClock, fakeSurface } from "deck-kit/testing";
import {
  chmodSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import type { CliOutcome } from "../plugin/connectors/kernel-envelope.ts";
import { lightConnector } from "../plugin/connectors/light.ts";
import { lightDial, lightDialId } from "../plugin/recipes/light-dial.ts";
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
): Promise<void> {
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
    const cliRunsInFlight: Array<Promise<CliOutcome>> = [];
    const runCli = (args: ReadonlyArray<string>): Promise<CliOutcome> => {
      const run = (async (): Promise<CliOutcome> => {
        const child = Bun.spawn(
          [process.execPath, "--no-env-file", "run", cli, ...args],
          {
            env: {
              PATH: process.env.PATH ?? "",
              XDG_CONFIG_HOME: folder,
              XDG_STATE_HOME: folder,
            },
            stdout: "pipe",
            stderr: "pipe",
          },
        );
        const [stdout, stderr] = await Promise.all([
          new Response(child.stdout).text(),
          new Response(child.stderr).text(),
          child.exited,
        ]);
        cliOutputs.push(stdout, stderr);
        return { kind: "exited", stdout };
      })();
      cliRunsInFlight.push(run);
      return run;
    };

    const clock = fakeClock(1_000_000);
    const surface = fakeSurface();
    const logs: Array<DeckLog> = [];
    const connector = lightConnector(runCli);
    const core = deckCore(
      {
        surface: surface.surface,
        open: () => Promise.resolve({ kind: "opened" }),
        now: clock.now,
        schedule: clock.schedule,
        log: (entry) => {
          logs.push(entry);
        },
      },
      {
        holdAfter: valueOrThrow(milliseconds(500)),
        staleAfterFailures: 2,
      },
      [plug(lightDialId, connector, lightDial)],
    );

    const copyId = valueOrThrow(actionId("dial-2"));
    await core.appear({
      id: copyId,
      device: valueOrThrow(deviceId("device-1")),
      control: lightDialId,
      saved: {},
    });
    await core.input(copyId, {
      kind: "turn",
      clicks: valueOrThrow(clicks(1)),
      dial: "released",
    });
    await Promise.allSettled(cliRunsInFlight);
    core.stop();

    const combined = [
      ...cliOutputs,
      ...logs.map((entry) => JSON.stringify(entry)),
      ...surface.saves.map((entry) => JSON.stringify(entry)),
    ].join("\n");
    expect(combined).not.toContain(secretToken);
    expect(combined).not.toContain(secretAddress);
    expect(combined).not.toContain(secretLight);
    expect(surface.saves).toEqual([]);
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
