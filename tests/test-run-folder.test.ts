import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  stopProcess,
  testRunFolderVariable,
  testRunProcessVariable,
} from "../scripts/test-run.ts";
import { testFolder } from "./support/test-folder.ts";

const root = resolve(import.meta.dir, "..");
const unguardedVariables = new Set([
  testRunFolderVariable,
  testRunProcessVariable,
  "STATE_TEST_DIR",
  "XDG_STATE_HOME",
  "npm_lifecycle_event",
  "CI",
]);

function childEnvironment(temp: string): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !unguardedVariables.has(name),
      ),
    ),
    TMPDIR: temp,
  };
}

function plainBunTest(probe: string, temp: string): number {
  const run = Bun.spawnSync([process.execPath, "test", probe], {
    cwd: root,
    env: childEnvironment(temp),
    stdout: "ignore",
    stderr: "ignore",
  });
  return run.exitCode;
}

function probeIn(folder: string, source: string): string {
  const probeFolder = join(folder, "probe");
  mkdirSync(probeFolder);
  const probe = join(probeFolder, "probe.test.ts");
  writeFileSync(probe, source);
  return probe;
}

test("a plain bun test run leaves no xdg-state folder in the temp folder", () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    'import { test } from "bun:test";\ntest("probe", () => {});\n',
  );
  const before = readdirSync(temp);

  const exitCode = plainBunTest(probe, temp);

  expect(exitCode).toBe(0);
  expect(readdirSync(temp)).toEqual(before);
});

test("a plain bun test run that fails leaves no xdg-state folder in the temp folder", () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    'import { expect, test } from "bun:test";\ntest("probe", () => { expect(1).toBe(2); });\n',
  );
  const before = readdirSync(temp);

  const exitCode = plainBunTest(probe, temp);

  expect(exitCode).not.toBe(0);
  expect(readdirSync(temp)).toEqual(before);
});

test("a plain bun test run that calls process exit leaves no xdg-state folder in the temp folder", () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    'import { test } from "bun:test";\ntest("probe", () => { process.exit(3); });\n',
  );
  const before = readdirSync(temp);

  const exitCode = plainBunTest(probe, temp);

  expect(exitCode).toBe(3);
  expect(readdirSync(temp)).toEqual(before);
});

test("a plain bun test run stopped by SIGTERM leaves no xdg-state folder in the temp folder", async () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    'import { test } from "bun:test";\ntest("probe", async () => {\n  console.log("probe-ready");\n  await new Promise(() => {});\n}, 600000);\n',
  );
  const before = readdirSync(temp);
  const child = spawn(process.execPath, ["test", probe], {
    cwd: root,
    detached: true,
    env: childEnvironment(temp),
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise<void>((done) => child.once("close", () => done()));
  const ready = new Promise<void>((found) => {
    let seen = "";
    const look = (chunk: Buffer) => {
      seen += chunk.toString();
      if (seen.includes("probe-ready")) found();
    };
    child.stdout.on("data", look);
    child.stderr.on("data", look);
  });

  try {
    await ready;
  } finally {
    if (child.pid !== undefined) stopProcess(child.pid, true, "SIGTERM");
    await closed;
  }

  expect(readdirSync(temp)).toEqual(before);
});
