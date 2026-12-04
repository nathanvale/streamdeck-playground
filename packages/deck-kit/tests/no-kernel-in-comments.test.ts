import { expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join, relative } from "node:path";
import ts from "typescript";

const packageRoot = join(import.meta.dir, "..");
const sourceFolders = ["contract", "core", "pieces", "stream-deck", "testing"];

function sourceFiles(folder: string): ReadonlyArray<string> {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory()
      ? sourceFiles(join(folder, entry.name))
      : entry.name.endsWith(".ts")
        ? [join(folder, entry.name)]
        : [],
  );
}

function commentsIn(file: string): ReadonlyArray<string> {
  const text = readFileSync(file, "utf8");
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const found = new Map<number, string>();
  const visit = (node: ts.Node): void => {
    for (const range of ts.getLeadingCommentRanges(text, node.pos) ?? [])
      found.set(range.pos, text.slice(range.pos, range.end));
    for (const range of ts.getTrailingCommentRanges(text, node.end) ?? [])
      found.set(range.pos, text.slice(range.pos, range.end));
    for (const child of node.getChildren(source)) visit(child);
  };
  visit(source);
  return [...found.values()];
}

test("no comment in deck-kit names a kernel", () => {
  const files = sourceFolders.flatMap((name) =>
    sourceFiles(join(packageRoot, name)),
  );
  const naming = files.flatMap((file) =>
    commentsIn(file)
      .filter((comment) => /kernel/i.test(comment))
      .map((comment) => `${relative(packageRoot, file)}: ${comment}`),
  );

  expect(files.length).toBeGreaterThan(10);
  expect(naming).toEqual([]);
});
