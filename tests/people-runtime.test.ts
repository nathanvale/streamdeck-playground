import { expect, test } from "bun:test";
import { openNote, peopleFeedRunner } from "../plugin/people-runtime.ts";

const envelope = JSON.stringify({
  result: {
    commandIdentity: "streamdeck-playground.people",
    causeCode: "SUCCESS_UNCHANGED",
    data: {
      people: [{ firstName: "Faye", noteLink: "obsidian://open?file=Faye" }],
    },
  },
});

test("the Feed runs the absolute Bun and CLI paths and reads the kernel result data", async () => {
  const calls: unknown[] = [];
  const runner = peopleFeedRunner(
    "/example/bin/bun",
    "/example/src/cli.ts",
    (command, args, options) => {
      calls.push({ command, args, options });
      return Promise.resolve({ stdout: envelope });
    },
  );
  const result = await runner();
  expect(calls).toEqual([
    {
      command: "/example/bin/bun",
      args: ["run", "/example/src/cli.ts", "people", "--json"],
      options: { timeout: 5000, maxBuffer: 1048576 },
    },
  ]);
  expect(result).toEqual({
    ok: true,
    data: {
      people: [{ firstName: "Faye", noteLink: "obsidian://open?file=Faye" }],
    },
  });
});

test("concurrent copies share one in-flight Feed process", async () => {
  let release: (result: { stdout: string }) => void = () => {};
  const pending = new Promise<{ stdout: string }>((resolve) => {
    release = resolve;
  });
  let starts = 0;
  const runner = peopleFeedRunner(
    "/example/bin/bun",
    "/example/src/cli.ts",
    () => {
      starts += 1;
      return pending;
    },
  );
  const a = runner();
  const b = runner();
  release({ stdout: envelope });
  expect(await a).toEqual(await b);
  expect(starts).toBe(1);
});

test.each([
  "{}",
  "not JSON",
  JSON.stringify({
    result: {
      commandIdentity: "other.people",
      causeCode: "SUCCESS_UNCHANGED",
      data: { people: [] },
    },
  }),
  JSON.stringify({
    result: {
      commandIdentity: "streamdeck-playground.people",
      causeCode: "SUCCESS_UNCHANGED",
      data: {
        people: [{ firstName: "Faye", noteLink: "https://example.test" }],
      },
    },
  }),
])("a malformed Feed returns a typed feed failure value", async (stdout) => {
  const runner = peopleFeedRunner(
    "/example/bin/bun",
    "/example/src/cli.ts",
    () => Promise.resolve({ stdout }),
  );
  expect(await runner()).toEqual({ ok: false, kind: "feed" });
});

test("a failing Feed process returns a typed feed failure value", async () => {
  const runner = peopleFeedRunner(
    "/example/bin/bun",
    "/example/src/cli.ts",
    () => Promise.reject(new Error("spawn-failed")),
  );
  expect(await runner()).toEqual({ ok: false, kind: "feed" });
});

test("the opener passes the Note link to macOS open as one argument through the fake", async () => {
  const calls: unknown[] = [];
  await openNote("obsidian://open?file=Faye", (command, args, options) => {
    calls.push({ command, args, options });
    return Promise.resolve({ stdout: "" });
  });
  expect(calls).toEqual([
    {
      command: "open",
      args: ["obsidian://open?file=Faye"],
      options: { timeout: 5000, maxBuffer: 4096 },
    },
  ]);
});

test("a relative Feed executable is refused before starting a process", () => {
  expect(() => peopleFeedRunner("bun", "/example/src/cli.ts")).toThrow(
    "feed-path",
  );
});
