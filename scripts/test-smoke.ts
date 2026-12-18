import { resolve } from "node:path";
import { refusalDocsUrl, runEntry } from "./refusal-entry.ts";
import { stopProcess } from "./test-run.ts";

export type StepCommand = {
  readonly script: string;
  readonly args: readonly string[];
};

export type StepExit =
  | { readonly kind: "exited"; readonly code: number }
  | { readonly kind: "signalled"; readonly signal: NodeJS.Signals };

export type StepRunner = (command: StepCommand) => Promise<StepExit>;

const testRunScript = "scripts/test-run.ts";
const smokeNodeScript = "scripts/smoke-node.ts";
const signalGraceMilliseconds = 2_000;
const forwardSignals = ["SIGINT", "SIGTERM", "SIGHUP"] as const;

export async function runTestSmoke(
  args: readonly string[],
  runStep: StepRunner,
): Promise<StepExit> {
  const testExit = await runStep({ script: testRunScript, args });
  if (args.length > 0 || testExit.kind !== "exited" || testExit.code !== 0)
    return testExit;
  return await runStep({ script: smokeNodeScript, args: [] });
}

async function spawnStep(
  command: StepCommand,
  cwd: string,
  env: Readonly<Record<string, string | undefined>>,
): Promise<StepExit> {
  const child = Bun.spawn([process.execPath, command.script, ...command.args], {
    cwd,
    env: { ...env },
    stdio: ["inherit", "inherit", "inherit"],
    detached: true,
  });
  const killGroup = (): void => {
    stopProcess(child.pid, true, "SIGKILL");
  };
  let escalation: ReturnType<typeof setTimeout> | undefined;
  let forwarded = false;
  const forward = (signal: NodeJS.Signals): void => {
    if (forwarded) {
      clearTimeout(escalation);
      killGroup();
      return;
    }
    forwarded = true;
    stopProcess(child.pid, true, signal);
    escalation = setTimeout(killGroup, signalGraceMilliseconds);
  };
  for (const signal of forwardSignals) process.on(signal, forward);
  try {
    const code = await child.exited;
    const rawSignal = child.signalCode;
    if (typeof rawSignal === "string")
      return { kind: "signalled", signal: rawSignal };
    return { kind: "exited", code };
  } finally {
    clearTimeout(escalation);
    for (const signal of forwardSignals) process.off(signal, forward);
    killGroup();
  }
}

function exitCodeOf(result: StepExit): number {
  switch (result.kind) {
    case "exited": {
      return result.code;
    }
    case "signalled": {
      process.kill(process.pid, result.signal);
      return 1;
    }
    default: {
      const unhandled: never = result;
      throw new Error(`Unhandled step exit: ${String(unhandled)}`);
    }
  }
}

if (import.meta.main) {
  await runEntry(
    {
      check: "test",
      repair:
        "run bun run test again from the repository root; if the same error returns, run bun run check:toolchain and apply the repair it names.",
      docs: refusalDocsUrl({ page: "test-run" }),
    },
    async () => {
      const root = resolve(import.meta.dir, "..");
      const result = await runTestSmoke(process.argv.slice(2), (command) =>
        spawnStep(command, root, process.env),
      );
      return exitCodeOf(result);
    },
  );
}
