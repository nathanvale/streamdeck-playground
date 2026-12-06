import { expect, test } from "bun:test";
import { chmodSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  testRunFolderVariable,
  testRunProcessVariable,
} from "../scripts/test-run.ts";
import {
  runTestSmoke,
  type StepCommand,
  type StepExit,
  type StepRunner,
} from "../scripts/test-smoke.ts";
import { testFolder } from "./support/test-folder.ts";

const root = resolve(import.meta.dir, "..");
const recursionGuardVariable = "TEST_SMOKE_ACTIVE";
const childTimeoutMilliseconds = 15_000;
const processTestTimeoutMilliseconds = 20_000;
const unguardedVariables = new Set([
  testRunFolderVariable,
  testRunProcessVariable,
  "STATE_TEST_DIR",
  "XDG_STATE_HOME",
  "npm_lifecycle_event",
  "CI",
]);

function childEnvironment(
  temp: string,
  fakeNode: string,
  smokeMarker: string,
): Record<string, string | undefined> {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !unguardedVariables.has(name),
      ),
    ),
    TMPDIR: temp,
    SMOKE_NODE: fakeNode,
    SMOKE_MARKER_FILE: smokeMarker,
    [recursionGuardVariable]: "1",
  };
}

function writeFakeNode(folder: string): {
  readonly fakeNode: string;
  readonly smokeMarker: string;
} {
  const fakeNode = join(folder, "fake-node");
  const smokeMarker = join(folder, "smoke-ran");
  writeFileSync(
    fakeNode,
    "#!/bin/sh\nprintf 'ran\\n' > \"$SMOKE_MARKER_FILE\"\necho v22.0.0\nexit 0\n",
  );
  chmodSync(fakeNode, 0o755);
  return { fakeNode, smokeMarker };
}

function writeProbe(
  folder: string,
  markerFile: string,
  passing: boolean,
): string {
  const probeFolder = join(folder, "probe");
  mkdirSync(probeFolder, { recursive: true });
  const probe = join(probeFolder, passing ? "pass.test.ts" : "fail.test.ts");
  const body = passing
    ? `writeFileSync(${JSON.stringify(markerFile)}, "ran");`
    : [
        `writeFileSync(${JSON.stringify(markerFile)}, "ran");`,
        'process.stderr.write("probe-failed-output\\n");',
        "expect(1).toBe(2);",
      ].join(" ");
  writeFileSync(
    probe,
    [
      'import { expect, test } from "bun:test";',
      'import { writeFileSync } from "node:fs";',
      `test("probe", () => { ${body} });`,
      "",
    ].join("\n"),
  );
  return probe;
}

function recordingRunner(outcomes: readonly StepExit[]): {
  readonly calls: StepCommand[];
  readonly runStep: StepRunner;
} {
  const calls: StepCommand[] = [];
  let index = 0;
  const runStep: StepRunner = (command) => {
    calls.push(command);
    const outcome = outcomes[index] ?? { kind: "exited", code: 0 };
    index += 1;
    return Promise.resolve(outcome);
  };
  return { calls, runStep };
}

function generatedArgumentVectors(): ReadonlyArray<readonly string[]> {
  const pathGroups: ReadonlyArray<readonly string[]> = [
    ["tests/cli.test.ts"],
    ["tests/people.test.ts", "tests/light-cli.test.ts"],
    ["tests/path with spaces/probe.test.ts"],
  ];
  const optionGroups: ReadonlyArray<readonly string[]> = [
    [],
    ["--bail=3"],
    ["--timeout", "5000"],
    ["-t", "dial press & && ; 'quoted'"],
    ["--", "tests/git-fixture.test.ts"],
  ];
  const vectors: Array<readonly string[]> = [];
  for (const options of optionGroups)
    if (options.length > 0) vectors.push(options);
  for (const paths of pathGroups) {
    for (const options of optionGroups) {
      vectors.push([...paths, ...options]);
      if (options.length > 0) vectors.push([...options, ...paths]);
    }
  }
  return vectors;
}

test(
  "bun run test with a test path runs that test and skips smoke:node",
  () => {
    if (process.env[recursionGuardVariable] === "1")
      throw new Error(
        "package.json test script ignored the given test path and ran tests/test-smoke.test.ts",
      );
    const folder = testFolder("test-smoke-");
    const temp = join(folder, "temp");
    mkdirSync(temp);
    const { fakeNode, smokeMarker } = writeFakeNode(folder);
    const probeMarker = join(folder, "probe-ran");
    const probe = writeProbe(folder, probeMarker, true);

    const run = Bun.spawnSync([process.execPath, "run", "test", probe], {
      cwd: root,
      env: childEnvironment(temp, fakeNode, smokeMarker),
      stdout: "pipe",
      stderr: "pipe",
      timeout: childTimeoutMilliseconds,
      killSignal: "SIGKILL",
    });

    expect(run.exitedDueToTimeout).toBe(false);
    expect(run.exitCode).toBe(0);
    expect(existsSync(probeMarker)).toBe(true);
    expect(existsSync(smokeMarker)).toBe(false);
  },
  processTestTimeoutMilliseconds,
);

test(
  "bun run test with a failing test path exits non-zero with its output visible and skips smoke:node",
  () => {
    if (process.env[recursionGuardVariable] === "1")
      throw new Error(
        "package.json test script ignored the given test path and ran tests/test-smoke.test.ts",
      );
    const folder = testFolder("test-smoke-");
    const temp = join(folder, "temp");
    mkdirSync(temp);
    const { fakeNode, smokeMarker } = writeFakeNode(folder);
    const probeMarker = join(folder, "probe-ran");
    const probe = writeProbe(folder, probeMarker, false);

    const run = Bun.spawnSync([process.execPath, "run", "test", probe], {
      cwd: root,
      env: childEnvironment(temp, fakeNode, smokeMarker),
      stdout: "pipe",
      stderr: "pipe",
      timeout: childTimeoutMilliseconds,
      killSignal: "SIGKILL",
    });

    const combinedOutput = `${run.stdout.toString()}${run.stderr.toString()}`;
    expect(run.exitedDueToTimeout).toBe(false);
    expect(run.exitCode).not.toBe(0);
    expect(existsSync(probeMarker)).toBe(true);
    expect(existsSync(smokeMarker)).toBe(false);
    expect(combinedOutput).toContain("probe-failed-output");
  },
  processTestTimeoutMilliseconds,
);

test(
  "runTestSmoke forwards every generated non-empty argument vector to test-run and skips smoke:node",
  async () => {
    const vectors = generatedArgumentVectors();
    expect(vectors.length).toBeGreaterThanOrEqual(25);

    for (const args of vectors) {
      const { calls, runStep } = recordingRunner([{ kind: "exited", code: 0 }]);
      const result = await runTestSmoke(args, runStep);

      expect(result).toEqual({ kind: "exited", code: 0 });
      expect(calls).toEqual([{ script: "scripts/test-run.ts", args }]);
    }
  },
);

test(
  "runTestSmoke runs smoke:node after a passing argument-free test run",
  async () => {
    const { calls, runStep } = recordingRunner([
      { kind: "exited", code: 0 },
      { kind: "exited", code: 0 },
    ]);

    const result = await runTestSmoke([], runStep);

    expect(result).toEqual({ kind: "exited", code: 0 });
    expect(calls).toEqual([
      { script: "scripts/test-run.ts", args: [] },
      { script: "scripts/smoke-node.ts", args: [] },
    ]);
  },
);

test(
  "runTestSmoke skips smoke:node and returns the failure when argument-free tests fail",
  async () => {
    const failures: ReadonlyArray<StepExit> = [
      { kind: "exited", code: 1 },
      { kind: "exited", code: 2 },
      { kind: "signalled", signal: "SIGTERM" },
      { kind: "signalled", signal: "SIGINT" },
    ];

    for (const failure of failures) {
      const { calls, runStep } = recordingRunner([
        failure,
        { kind: "exited", code: 0 },
      ]);

      const result = await runTestSmoke([], runStep);

      expect(result).toEqual(failure);
      expect(calls).toEqual([{ script: "scripts/test-run.ts", args: [] }]);
    }
  },
);

test(
  "runTestSmoke returns a failing smoke:node exit after passing tests",
  async () => {
    const failures: ReadonlyArray<StepExit> = [
      { kind: "exited", code: 1 },
      { kind: "signalled", signal: "SIGTERM" },
    ];

    for (const failure of failures) {
      const { calls, runStep } = recordingRunner([
        { kind: "exited", code: 0 },
        failure,
      ]);

      const result = await runTestSmoke([], runStep);

      expect(result).toEqual(failure);
      expect(calls).toEqual([
        { script: "scripts/test-run.ts", args: [] },
        { script: "scripts/smoke-node.ts", args: [] },
      ]);
    }
  },
);
