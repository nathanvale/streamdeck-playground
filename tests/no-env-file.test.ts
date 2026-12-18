import { expect, test } from "bun:test";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { fieldOf } from "deck-kit";
import { bunCliRun } from "../plugin/connectors/cli-run.ts";
import { testFolder } from "./support/test-folder.ts";

const cliPath = resolve(import.meta.dir, "..", "src", "cli.ts");

function environmentWithoutStateBase(home: string): NodeJS.ProcessEnv {
  return {
    ...Object.fromEntries(
      Object.entries(process.env).filter(([name]) => name !== "XDG_STATE_HOME"),
    ),
    HOME: home,
  };
}

test("a planted .env changes nothing the CLI reads", async () => {
  const folder = testFolder("no-env-file-");
  const home = join(folder, "home");
  const planted = join(folder, "planted");
  mkdirSync(home);
  writeFileSync(join(folder, ".env"), `XDG_STATE_HOME=${planted}\n`);
  const run = bunCliRun(process.execPath, cliPath, {
    cwd: folder,
    env: environmentWithoutStateBase(home),
  });

  const outcome = await run(["people", "--json"]);

  expect(outcome.kind).toBe("exited");
  const stdout = outcome.kind === "exited" ? outcome.stdout : "";
  const file = fieldOf(fieldOf(JSON.parse(stdout), "diagnostics"), "file");
  expect(typeof file).toBe("string");
  expect(String(file)).toStartWith(home);
  expect(existsSync(planted)).toBe(false);
});
