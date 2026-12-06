import { expect, test } from "bun:test";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, extname, join, relative } from "node:path";
import * as pieces from "../pieces/pieces.ts";

const packageRoot = join(import.meta.dir, "..");
const situationsFile = join(
  packageRoot,
  "skills",
  "deck-design",
  "situations.md",
);
const bannedNames = new Set(["utils", "helpers", "common", "shared", "misc"]);

function situationPieces(markdown: string): ReadonlySet<string> {
  const names = new Set<string>();
  let column = 0;
  let inHeader = false;
  Bun.markdown.render(markdown, {
    thead(children) {
      inHeader = true;
      const out = children;
      inHeader = false;
      return out;
    },
    tr(children) {
      column = 0;
      return children;
    },
    td(children) {
      column += 1;
      if (!inHeader && column === 2) {
        const text = children.replaceAll("`", "").trim();
        const identifier = text.split("(")[0]?.trim() ?? "";
        if (identifier !== "") names.add(identifier);
      }
      return children;
    },
  });
  return names;
}

function catalogueProblems(
  exportNames: ReadonlyArray<string>,
  situationsPath: string,
): ReadonlyArray<string> {
  const problems: Array<string> = [];
  if (exportNames.length === 0)
    problems.push("pieces/ has no exports; expected at least one Piece.");
  if (!existsSync(situationsPath)) {
    problems.push(`${situationsPath} does not exist.`);
    return problems;
  }
  const documented = situationPieces(readFileSync(situationsPath, "utf8"));
  for (const name of exportNames) {
    if (!documented.has(name))
      problems.push(`Piece "${name}" has no row in situations.md.`);
  }
  return problems;
}

function bannedEntries(root: string): ReadonlyArray<string> {
  const found: Array<string> = [];
  function walk(folder: string): void {
    for (const entry of readdirSync(folder, { withFileTypes: true })) {
      if (entry.name === "node_modules") continue;
      const full = join(folder, entry.name);
      const stem = entry.isDirectory()
        ? entry.name
        : basename(entry.name, extname(entry.name));
      if (bannedNames.has(stem.toLowerCase())) found.push(relative(root, full));
      if (entry.isDirectory()) walk(full);
    }
  }
  walk(root);
  return found;
}

test("every export of pieces/ has a row in situations.md", () => {
  const exportNames = Object.keys(pieces).sort();
  expect(exportNames.length).toBeGreaterThan(0);
  expect(catalogueProblems(exportNames, situationsFile)).toEqual([]);
});

test("no file or folder in deck-kit is named utils, helpers, common, shared or misc", () => {
  expect(bannedEntries(packageRoot)).toEqual([]);
});

test("the catalogue test refuses an empty export list or a missing situations.md", () => {
  expect(catalogueProblems([], situationsFile).join("\n")).toContain(
    "no exports",
  );
  expect(
    catalogueProblems(
      ["ignore"],
      join(packageRoot, "missing-situations.md"),
    ).join("\n"),
  ).toContain("does not exist");
  expect(
    catalogueProblems(["undocumentedPiece"], situationsFile).join("\n"),
  ).toContain('Piece "undocumentedPiece" has no row');
});
