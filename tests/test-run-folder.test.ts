import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  watch,
  writeFileSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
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

function waitForReady(
  folder: string,
  name: string,
  child: ChildProcess,
): Promise<void> {
  const readyPath = join(folder, name);
  return new Promise<void>((resolveReady, rejectReady) => {
    const onClose = () => {
      watcher.close();
      rejectReady(new Error("The probe exited before signalling readiness."));
    };
    const finish = () => {
      child.off("close", onClose);
      watcher.close();
      resolveReady();
    };
    const watcher = watch(folder, () => {
      if (existsSync(readyPath)) finish();
    });
    child.once("close", onClose);
    if (existsSync(readyPath)) finish();
  });
}

test("a plain bun test run stopped by SIGTERM leaves no xdg-state folder in the temp folder", async () => {
  const temp = testFolder("test-run-folder-");
  const readyName = "probe-ready";
  const probe = probeIn(
    temp,
    [
      'import { test } from "bun:test";',
      'import { writeFileSync } from "node:fs";',
      'import { join } from "node:path";',
      'test("probe", async () => {',
      `  writeFileSync(join(import.meta.dir, ${JSON.stringify(readyName)}), "");`,
      "  await new Promise(() => {});",
      "}, 600000);",
      "",
    ].join("\n"),
  );
  const before = readdirSync(temp);
  const child = spawn(process.execPath, ["test", probe], {
    cwd: root,
    detached: true,
    env: childEnvironment(temp),
    stdio: ["ignore", "ignore", "ignore"],
  });
  const closed = new Promise<void>((done) => child.once("close", () => done()));
  const ready = waitForReady(dirname(probe), readyName, child);

  try {
    await ready;
  } finally {
    if (child.pid !== undefined) stopProcess(child.pid, true, "SIGTERM");
    await closed;
  }

  expect(readdirSync(temp)).toEqual(before);
});
