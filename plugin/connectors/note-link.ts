import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { NoteLink, OpenOutcome } from "deck-kit";

const execute = promisify(execFile);
const openTimeoutMilliseconds = 5000;
const openMaxBufferBytes = 4096;

type OpenExecute = (
  command: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

export async function openNote(
  link: NoteLink,
  run: OpenExecute = execute,
): Promise<OpenOutcome> {
  try {
    await run("open", [link], {
      timeout: openTimeoutMilliseconds,
      maxBuffer: openMaxBufferBytes,
    });
    return { kind: "opened" };
  } catch {
    return { kind: "failed" };
  }
}
