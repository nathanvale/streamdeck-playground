import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import type { CliOutcome } from "./kernel-envelope.ts";

const execute = promisify(execFile);
const backstopMilliseconds = 5000;
const outputLimitBytes = 1048576;

function stdoutOf(error: unknown): string | undefined {
  const stdout: unknown = Reflect.get(Object(error), "stdout");
  return typeof stdout === "string" && stdout !== "" ? stdout : undefined;
}

function outcomeOfError(error: unknown): CliOutcome {
  const code: unknown = Reflect.get(Object(error), "code");
  if (code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER")
    return { kind: "oversized" };
  if (Reflect.get(Object(error), "killed") === true) return { kind: "killed" };
  const stdout = stdoutOf(error);
  return stdout === undefined
    ? { kind: "failedToStart" }
    : { kind: "exited", stdout };
}

export type CliRun = (args: ReadonlyArray<string>) => Promise<CliOutcome>;

export type CliRunPlace = {
  readonly cwd?: string;
  readonly env?: NodeJS.ProcessEnv;
};

export function bunCliRun(
  bunPath: string,
  cliPath: string,
  place: CliRunPlace = {},
): CliRun {
  if (!isAbsolute(bunPath) || !isAbsolute(cliPath))
    throw new Error("feed-path");
  return async (args) => {
    try {
      const { stdout } = await execute(
        bunPath,
        ["--no-env-file", "run", cliPath, ...args],
        {
          timeout: backstopMilliseconds,
          maxBuffer: outputLimitBytes,
          ...place,
        },
      );
      return { kind: "exited", stdout };
    } catch (error) {
      return outcomeOfError(error);
    }
  };
}
