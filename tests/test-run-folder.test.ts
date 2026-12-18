import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import type { ChildProcess } from "node:child_process";
import { mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  stopProcess,
  testRunFolderVariable,
  testRunProcessVariable,
} from "../scripts/test-run.ts";
import { testFolder } from "./support/test-folder.ts";

const root = resolve(import.meta.dir, "..");
const readyMarker = "probe-ready";
const readyDeadlineMilliseconds = 3_000;
const stderrTailLimit = 1_024;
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

function plainBunTest(
  probe: string,
  temp: string,
): { readonly exitCode: number; readonly output: string } {
  const run = Bun.spawnSync([process.execPath, "test", probe], {
    cwd: root,
    env: childEnvironment(temp),
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: run.exitCode,
    output: `${run.stderr.toString()}${run.stdout.toString()}`,
  };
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

  const ran = plainBunTest(probe, temp);

  expect(ran.exitCode, ran.output).toBe(0);
  expect(readdirSync(temp)).toEqual(before);
});

test("a plain bun test run that fails leaves no xdg-state folder in the temp folder", () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    'import { expect, test } from "bun:test";\ntest("probe", () => { expect(1).toBe(2); });\n',
  );
  const before = readdirSync(temp);

  const ran = plainBunTest(probe, temp);

  expect(ran.exitCode, ran.output).not.toBe(0);
  expect(readdirSync(temp)).toEqual(before);
});

test("a plain bun test run that calls process exit leaves no xdg-state folder in the temp folder", () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    'import { test } from "bun:test";\ntest("probe", () => { process.exit(3); });\n',
  );
  const before = readdirSync(temp);

  const ran = plainBunTest(probe, temp);

  expect(ran.exitCode, ran.output).toBe(3);
  expect(readdirSync(temp)).toEqual(before);
});

function appendTail(current: string, chunk: string, limit: number): string {
  const combined = current + chunk;
  return combined.length <= limit ? combined : combined.slice(-limit);
}

function formatFailure(
  reason: string,
  exitCode: number | null,
  signal: NodeJS.Signals | null,
  stderrTail: string,
): string {
  const tail = stderrTail.trim();
  const details = [
    `exit=${String(exitCode)}`,
    `signal=${String(signal)}`,
    `stderr=${tail === "" ? "(empty)" : tail}`,
  ];
  return `${reason} (${details.join(", ")})`;
}

function waitForReady(child: ChildProcess, marker: string): Promise<void> {
  return new Promise<void>((resolveReady, rejectReady) => {
    let settled = false;
    let seen = "";
    let stderrTail = "";
    const seenLimit = Math.max(stderrTailLimit, marker.length * 2);

    const release = () => {
      clearTimeout(deadline);
      child.off("close", onClose);
      child.off("error", onError);
      child.stdout?.off("data", onStdout);
      child.stderr?.off("data", onStderr);
      child.stdout?.destroy();
      child.stderr?.destroy();
    };

    const fail = (
      reason: string,
      exitCode: number | null,
      signal: NodeJS.Signals | null,
    ) => {
      if (settled) return;
      settled = true;
      release();
      rejectReady(
        new Error(formatFailure(reason, exitCode, signal, stderrTail)),
      );
    };

    const accept = (text: string) => {
      seen = appendTail(seen, text, seenLimit);
      if (!seen.includes(marker) || settled) return;
      settled = true;
      release();
      resolveReady();
    };

    const onStdout = (chunk: Buffer) => {
      accept(chunk.toString("utf8"));
    };

    const onStderr = (chunk: Buffer) => {
      const text = chunk.toString("utf8");
      stderrTail = appendTail(stderrTail, text, stderrTailLimit);
      accept(text);
    };

    const onClose = (code: number | null, signal: NodeJS.Signals | null) => {
      fail("The probe exited before signalling readiness.", code, signal);
    };

    const onError = (error: Error) => {
      fail(
        `The probe failed to start: ${error.message}`,
        child.exitCode,
        child.signalCode,
      );
    };

    const deadline = setTimeout(() => {
      fail(
        `The probe did not signal readiness within ${readyDeadlineMilliseconds} ms.`,
        child.exitCode,
        child.signalCode,
      );
    }, readyDeadlineMilliseconds);

    child.stdout?.on("data", onStdout);
    child.stderr?.on("data", onStderr);
    child.once("close", onClose);
    child.once("error", onError);
  });
}

test("a plain bun test run stopped by SIGTERM leaves no xdg-state folder in the temp folder", async () => {
  const temp = testFolder("test-run-folder-");
  const probe = probeIn(
    temp,
    [
      'import { test } from "bun:test";',
      'test("probe", async () => {',
      `  process.stderr.write(${JSON.stringify(`${readyMarker}\n`)});`,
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
    stdio: ["ignore", "pipe", "pipe"],
  });
  const closed = new Promise<void>((done) => {
    const finish = () => {
      child.off("close", finish);
      child.off("error", finish);
      done();
    };
    child.once("close", finish);
    child.once("error", finish);
  });
  const ready = waitForReady(child, readyMarker);

  try {
    await ready;
  } finally {
    if (child.pid !== undefined) stopProcess(child.pid, true, "SIGTERM");
    await closed;
  }

  expect(readdirSync(temp)).toEqual(before);
});
