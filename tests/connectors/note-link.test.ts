import { expect, test } from "bun:test";
import { noteLink, valueOrThrow } from "deck-kit";
import { openNote } from "../../plugin/connectors/note-link.ts";

test("openNote passes the Note link to macOS open as one argument through the fake", async () => {
  const calls: Array<unknown> = [];
  const link = valueOrThrow(noteLink("obsidian://open?file=Faye"));

  const outcome = await openNote(link, (command, args, options) => {
    calls.push({ command, args, options });
    return Promise.resolve({ stdout: "" });
  });

  expect(outcome).toEqual({ kind: "opened" });
  expect(calls).toEqual([
    {
      command: "open",
      args: ["obsidian://open?file=Faye"],
      options: { timeout: 5000, maxBuffer: 4096 },
    },
  ]);
});

test("openNote returns failed when open rejects", async () => {
  const link = valueOrThrow(noteLink("obsidian://open?file=Faye"));
  const outcome = await openNote(link, () =>
    Promise.reject(new Error("open-failed")),
  );
  expect(outcome).toEqual({ kind: "failed" });
});
