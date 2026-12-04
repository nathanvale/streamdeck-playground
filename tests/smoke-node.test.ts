import { expect, test } from "bun:test";
import { spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  watch,
  writeFileSync,
} from "node:fs";
import { join, resolve } from "node:path";
import { stopProcess } from "../scripts/test-run.ts";
import { testFolder } from "./support/test-folder.ts";

const root = resolve(import.meta.dir, "..");
const buildAndStopBoundMilliseconds = 90000;

const nodeThatIgnoresTermination = `#!/bin/sh
if [ "$1" = "--version" ]; then echo v22.0.0; exit 0; fi
trap '' TERM
sleep 600 &
printf '%s %s\\n' "$$" "$!" > "$FAKE_NODE_READY.tmp"
mv "$FAKE_NODE_READY.tmp" "$FAKE_NODE_READY"
wait
`;

function waitForFile(folder: string, file: string): Promise<void> {
  return new Promise((found) => {
    const watcher = watch(folder, () => {
      if (!existsSync(file)) return;
      watcher.close();
      found();
    });
    if (existsSync(file)) {
      watcher.close();
      found();
    }
  });
}

function isRunning(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

test(
  "smoke:node stopped by SIGTERM stops the plugin process group and removes its temp folder",
  async () => {
    const folder = testFolder("smoke-node-test-");
    const temp = join(folder, "temp");
    const fakeNode = join(folder, "fake-node");
    const ready = join(folder, "ready");
    mkdirSync(temp);
    writeFileSync(fakeNode, nodeThatIgnoresTermination);
    chmodSync(fakeNode, 0o755);
    const smoke = spawn(process.execPath, ["scripts/smoke-node.ts"], {
      cwd: root,
      detached: true,
      env: {
        ...process.env,
        TMPDIR: temp,
        SMOKE_NODE: fakeNode,
        FAKE_NODE_READY: ready,
      },
      stdio: "ignore",
    });
    const closed = new Promise<void>((done) =>
      smoke.once("close", () => done()),
    );
    let pids: ReadonlyArray<number> = [];

    try {
      await waitForFile(folder, ready);
      pids = readFileSync(ready, "utf8").trim().split(" ").map(Number);
      smoke.kill("SIGTERM");
      await closed;

      expect(pids).toHaveLength(2);
      expect(pids.filter(isRunning)).toEqual([]);
      expect(readdirSync(temp)).toEqual([]);
    } finally {
      for (const pid of pids) stopProcess(pid, false, "SIGKILL");
      if (smoke.pid !== undefined) stopProcess(smoke.pid, true, "SIGKILL");
    }
  },
  buildAndStopBoundMilliseconds,
);
