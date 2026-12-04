import { execFile } from "node:child_process";
import { isAbsolute } from "node:path";
import { promisify } from "node:util";
import { noteLink, readPeopleFeed } from "../src/people-feed.ts";
import type { PeopleFeed } from "../src/people-feed.ts";
import type { ConnectorResult } from "./dial-engine.ts";

const execute = promisify(execFile);
type Execute = (
  command: string,
  args: string[],
  options: { timeout: number; maxBuffer: number },
) => Promise<{ stdout: string }>;

function readFeedOutput(stdout: string): PeopleFeed | undefined {
  let envelope: unknown;
  try {
    envelope = JSON.parse(stdout);
  } catch {
    return undefined;
  }
  if (typeof envelope !== "object" || envelope === null) return undefined;
  const result: unknown = Reflect.get(envelope, "result");
  if (
    typeof result !== "object" ||
    result === null ||
    Reflect.get(result, "commandIdentity") !== "streamdeck-playground.people" ||
    Reflect.get(result, "causeCode") !== "SUCCESS_UNCHANGED"
  )
    return undefined;
  return readPeopleFeed(Reflect.get(result, "data"));
}

export function peopleFeedRunner(
  bunPath: string,
  cliPath: string,
  run: Execute = execute,
): () => Promise<ConnectorResult<PeopleFeed>> {
  if (!isAbsolute(bunPath) || !isAbsolute(cliPath))
    throw new Error("feed-path");
  let pending: Promise<ConnectorResult<PeopleFeed>> | undefined;
  return () => {
    pending ??= run(bunPath, ["run", cliPath, "people", "--json"], {
      timeout: 5000,
      maxBuffer: 1048576,
    })
      .then(({ stdout }): ConnectorResult<PeopleFeed> => {
        const feed = readFeedOutput(stdout);
        return feed === undefined
          ? { ok: false, kind: "feed" }
          : { ok: true, data: feed };
      })
      .catch((): ConnectorResult<PeopleFeed> => ({ ok: false, kind: "feed" }))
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
