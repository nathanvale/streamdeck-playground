import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import { noteLink, readPeopleFeed } from "../src/people-feed.ts";
import type { PeopleFeed } from "../src/people-feed.ts";

const execute = promisify(execFile);
type Execute = (
  command: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

function readFeedOutput(stdout: string): PeopleFeed {
  const envelope: unknown = JSON.parse(stdout);
  if (typeof envelope !== "object" || envelope === null)
    throw new Error("feed-envelope");
  const result: unknown = Reflect.get(envelope, "result");
  if (
    typeof result !== "object" ||
    result === null ||
    Reflect.get(result, "commandIdentity") !== "streamdeck-playground.people" ||
    Reflect.get(result, "causeCode") !== "SUCCESS_UNCHANGED"
  )
    throw new Error("feed-result");
  const feed = readPeopleFeed(Reflect.get(result, "data"));
  if (feed === undefined) throw new Error("feed-data");
  return feed;
}

export function peopleFeedRunner(
  bunPath: string,
  cliPath: string,
  run: Execute = execute,
): () => Promise<PeopleFeed> {
  if (!isAbsolute(bunPath) || !isAbsolute(cliPath))
    throw new Error("feed-path");
  let pending: Promise<PeopleFeed> | undefined;
  return () => {
    pending ??= run(bunPath, ["run", cliPath, "people", "--json"], {
      timeout: 5000,
      maxBuffer: 1048576,
    })
      .then(({ stdout }) => readFeedOutput(stdout))
      .finally(() => {
        pending = undefined;
      });
    return pending;
  };
}

export async function openNote(
  link: string,
  run: Execute = execute,
): Promise<void> {
  if (noteLink(link) === undefined) throw new Error("note-link");
  await run("open", [link], { timeout: 5000, maxBuffer: 4096 });
}
