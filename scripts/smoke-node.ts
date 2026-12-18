import { spawn, spawnSync } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  watch,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join, resolve } from "node:path";
import { decodeStrict } from "./strict-text.ts";
import { stopProcess } from "./test-run.ts";

const root = resolve(import.meta.dir, "..");
const pluginUuid = "com.example.wikideck";
const keyUuid = "com.example.wikideck.person-key";
const firstPerson = "Bea";
const firstLink = "obsidian://open?vault=example-vault&file=People%2FBea";
const waitMilliseconds = 20000;
const minimumNodeMajor = 20;
const scratchPrefix = "smoke-node-";
const stopGraceMilliseconds = 2000;

type Message = Readonly<Record<string, unknown>>;

function fieldOf(value: unknown, name: string): unknown {
  return typeof value === "object" && value !== null
    ? Reflect.get(value, name)
    : undefined;
}

function decodeBytes(
  data: Buffer | ArrayBuffer | Uint8Array,
  label: string,
): string {
  const bytes = data instanceof ArrayBuffer ? new Uint8Array(data) : data;
  const decoded = decodeStrict(bytes);
  if (decoded.kind !== "ok")
    throw new Error(
      `${label} is not valid UTF-8 text: ${decoded.cause.message}`,
    );
  return decoded.text;
}

function messageOf(data: string | Buffer | ArrayBuffer | Uint8Array): Message {
  const parsed: unknown = JSON.parse(
    typeof data === "string" ? data : decodeBytes(data, "WebSocket message"),
  );
  return typeof parsed === "object" && parsed !== null ? { ...parsed } : {};
}

function nodeMajor(node: string): number {
  const run = spawnSync(node, ["--version"]);
  const stdout =
    run.stdout === null ? "" : decodeBytes(run.stdout, `${node} --version`);
  const major = /^v(\d+)\./.exec(stdout.trim())?.[1];
  if (major === undefined)
    throw new Error(`Could not read the Node version from ${node}.`);
  return Number(major);
}

function waitFor(
  describe: string,
  attempt: () => boolean,
  subscribe: (retry: () => void) => () => void,
): Promise<void> {
  return new Promise((done, failed) => {
    const stop = subscribe(() => {
      if (attempt()) {
        clearTimeout(watchdog);
        stop();
        done();
      }
    });
    const watchdog = setTimeout(() => {
      stop();
      failed(new Error(`Timed out waiting for ${describe}.`));
    }, waitMilliseconds);
    if (attempt()) {
      clearTimeout(watchdog);
      stop();
      done();
    }
  });
}

const build = spawnSync("bun", [join(root, "scripts", "build-plugin.ts")], {
  cwd: root,
});
if (build.status !== 0) {
  const stderr =
    build.stderr === null
      ? ""
      : decodeBytes(build.stderr, "build-plugin stderr");
  throw new Error(`The plugin build failed:\n${stderr}`);
}

const node = process.env.SMOKE_NODE ?? "node";
const major = nodeMajor(node);
if (major < minimumNodeMajor)
  throw new Error(
    `The smoke run needs Node ${String(minimumNodeMajor)} or newer, found ${String(major)}.`,
  );

const scratch = mkdtempSync(join(tmpdir(), scratchPrefix));
const pluginFolder = join(scratch, "plugin");
const stubFolder = join(scratch, "stub");
const openedFile = join(scratch, "opened.txt");
const received: Array<Message> = [];
const listeners = new Set<() => void>();
let child: ReturnType<typeof spawn> | undefined;
let server: ReturnType<typeof Bun.serve> | undefined;
let deck: { readonly send: (text: string) => unknown } | undefined;

function removeScratch(): void {
  rmSync(scratch, { recursive: true, force: true });
}

async function stopPluginGroup(): Promise<void> {
  const pid = child?.pid;
  if (child === undefined || pid === undefined) return;
  const exited = new Promise<void>((done) => {
    if (child?.exitCode !== null || child.signalCode !== null) done();
    else child.once("exit", () => done());
  });
  stopProcess(pid, true, "SIGTERM");
  let grace: ReturnType<typeof setTimeout> | undefined;
  await Promise.race([
    exited,
    new Promise<void>((done) => {
      grace = setTimeout(done, stopGraceMilliseconds);
    }),
  ]);
  clearTimeout(grace);
  stopProcess(pid, true, "SIGKILL");
}

const stopSignals = ["SIGHUP", "SIGINT", "SIGTERM"] as const;
for (const signal of stopSignals) {
  const onSignal = (): void => {
    process.off(signal, onSignal);
    void stopPluginGroup()
      .then(() => server?.stop(true))
      .then(() => {
        removeScratch();
        process.kill(process.pid, signal);
      });
  };
  process.on(signal, onSignal);
}
process.on("exit", removeScratch);

function subscribeFolder(retry: () => void): () => void {
  const watcher = watch(scratch, retry);
  return () => {
    watcher.close();
  };
}

function subscribeMessages(retry: () => void): () => void {
  listeners.add(retry);
  return () => {
    listeners.delete(retry);
  };
}

function sent(event: string): ReadonlyArray<Message> {
  return received.filter((message) => message.event === event);
}

try {
  cpSync(join(root, "dist", `${pluginUuid}.sdPlugin`), pluginFolder, {
    recursive: true,
  });
  mkdirSync(stubFolder);
  writeFileSync(
    join(stubFolder, "open"),
    `#!/bin/sh\nprintf '%s\\n' "$1" >> "${openedFile}"\n`,
  );
  chmodSync(join(stubFolder, "open"), 0o755);

  server = Bun.serve({
    port: 0,
    hostname: "127.0.0.1",
    fetch: (request, upgrading) =>
      upgrading.upgrade(request, { data: undefined })
        ? undefined
        : new Response("no", { status: 400 }),
    websocket: {
      open: (socket) => {
        deck = socket;
      },
      message: (socket, data) => {
        const message = messageOf(data);
        received.push(message);
        if (message.event === "registerPlugin")
          socket.send(
            JSON.stringify({
              event: "willAppear",
              action: keyUuid,
              context: "key-1",
              device: "device-1",
              payload: {
                controller: "Keypad",
                coordinates: { column: 0, row: 0 },
                isInMultiAction: false,
                settings: {},
                state: 0,
              },
            }),
          );
        for (const retry of [...listeners]) retry();
      },
    },
  });
  const port = server.port;
  const info = {
    application: {
      font: "Arial",
      language: "en",
      platform: "mac",
      platformVersion: "14.0",
      version: "7.1.0",
    },
    plugin: { uuid: pluginUuid, version: "0.1.0.0" },
    devicePixelRatio: 2,
    colors: {},
    devices: [
      {
        id: "device-1",
        name: "Smoke Deck",
        size: { columns: 8, rows: 4 },
        type: 7,
      },
    ],
  };
  child = spawn(
    node,
    [
      "bin/plugin.js",
      "-port",
      String(port),
      "-pluginUUID",
      pluginUuid,
      "-registerEvent",
      "registerPlugin",
      "-info",
      JSON.stringify(info),
    ],
    {
      cwd: pluginFolder,
      detached: true,
      stdio: "ignore",
      env: {
        ...process.env,
        PATH: `${stubFolder}${delimiter}${process.env.PATH ?? ""}`,
        XDG_STATE_HOME: join(scratch, "state"),
        HOME: scratch,
      },
    },
  );

  await waitFor(
    "the Person key card for the first person",
    () =>
      sent("setImage").some((message) => {
        const payload = fieldOf(message, "payload");
        const image = fieldOf(payload, "image");
        return (
          fieldOf(message, "context") === "key-1" &&
          typeof image === "string" &&
          decodeURIComponent(image).includes(`>${firstPerson}</text>`)
        );
      }),
    subscribeMessages,
  );

  const keyEvent = (event: "keyDown" | "keyUp"): string =>
    JSON.stringify({
      event,
      action: keyUuid,
      context: "key-1",
      device: "device-1",
      payload: {
        controller: "Keypad",
        coordinates: { column: 0, row: 0 },
        isInMultiAction: false,
        settings: {},
        state: 0,
      },
    });
  if (deck === undefined) throw new Error("The plugin never connected.");
  deck.send(keyEvent("keyDown"));
  deck.send(keyEvent("keyUp"));

  await waitFor(
    "the open command for the first person's note",
    () =>
      existsSync(openedFile) &&
      decodeBytes(readFileSync(openedFile), openedFile).includes(firstLink),
    subscribeFolder,
  );
  process.stdout.write(
    `smoke:node passed on Node ${String(major)}: the Person key drew ${firstPerson} and a press ran open for the first note.\n`,
  );
} finally {
  await stopPluginGroup();
  await server?.stop(true);
  removeScratch();
}
