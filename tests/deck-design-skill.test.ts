import { describe, expect, test } from "bun:test";
import {
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { insideFolder } from "../scripts/test-run.ts";
import { testFolder } from "./support/test-folder.ts";

const repoRoot = realpathSync.native(join(import.meta.dir, ".."));
const packageRoot = join(repoRoot, "packages", "deck-kit");
const skillFolder = join(packageRoot, "skills", "deck-design");
const expectedSkillEntry = "./skills/deck-design";
const expectedManifestPaths = [
  join(packageRoot, "plugin.json"),
  join(packageRoot, ".claude-plugin", "plugin.json"),
] as const;
const expectedSymlinkPaths = [
  join(repoRoot, ".claude", "skills", "deck-design"),
  join(repoRoot, ".agents", "skills", "deck-design"),
] as const;
const expectedSkillFiles = [
  "SKILL.md",
  "connector.md",
  "gates.md",
  "review-checklist.md",
  "situations.md",
  "vocabulary.md",
] as const;

function ownValue(value: unknown, key: string): unknown {
  if (typeof value !== "object" || value === null) return undefined;
  const found: unknown = Object.getOwnPropertyDescriptor(value, key)?.value;
  return found;
}

function manifestProblems(manifestPath: string): ReadonlyArray<string> {
  if (!existsSync(manifestPath)) return [`${manifestPath} does not exist.`];
  let parsed: unknown;
  try {
    parsed = JSON.parse(readFileSync(manifestPath, "utf8"));
  } catch (error) {
    return [`${manifestPath} is not valid JSON: ${String(error)}`];
  }
  const skills = ownValue(parsed, "skills");
  if (!Array.isArray(skills)) return [`${manifestPath} has no skills array.`];
  const entries: string[] = [];
  for (const entry of skills) {
    if (typeof entry !== "string")
      return [`${manifestPath} has a non-string entry in skills.`];
    entries.push(entry);
  }
  if (!entries.includes(expectedSkillEntry))
    return [
      `${manifestPath} does not list ${expectedSkillEntry} in skills (found ${JSON.stringify(entries)}).`,
    ];
  return [];
}

function symlinkProblems(
  linkPath: string,
  expectedTargetFolder: string,
): ReadonlyArray<string> {
  let stats: ReturnType<typeof lstatSync>;
  try {
    stats = lstatSync(linkPath);
  } catch {
    return [`${linkPath} does not exist.`];
  }
  if (!stats.isSymbolicLink()) return [`${linkPath} is not a symbolic link.`];
  const rawTarget = readlinkSync(linkPath);
  if (isAbsolute(rawTarget))
    return [
      `${linkPath} uses an absolute target (${rawTarget}); expected a relative symlink.`,
    ];
  let resolvedTarget: string;
  try {
    resolvedTarget = realpathSync.native(linkPath);
  } catch {
    return [`${linkPath} is a broken symlink (points to ${rawTarget}).`];
  }
  let resolvedExpected: string;
  try {
    resolvedExpected = realpathSync.native(expectedTargetFolder);
  } catch {
    return [`Expected target folder ${expectedTargetFolder} does not exist.`];
  }
  if (resolvedTarget !== resolvedExpected)
    return [
      `${linkPath} resolves to ${resolvedTarget}, expected ${resolvedExpected}.`,
    ];
  return [];
}

function markdownHrefs(markdown: string): ReadonlyArray<string> {
  const hrefs: Array<string> = [];
  Bun.markdown.render(markdown, {
    link(children, meta) {
      if (typeof meta.href === "string") hrefs.push(meta.href);
      return children;
    },
  });
  return hrefs;
}

function isRelativeFileHref(href: string): boolean {
  if (href === "" || href.startsWith("#")) return false;
  if (/^[A-Za-z][A-Za-z0-9+.-]*:/.test(href)) return false;
  return true;
}

function stripFragmentAndQuery(href: string): string {
  const withoutHash = href.split("#")[0] ?? "";
  return withoutHash.split("?")[0] ?? "";
}

function markdownLinkProblems(
  markdownFile: string,
  allowedRoot: string,
): ReadonlyArray<string> {
  const realRoot = realpathSync.native(allowedRoot);
  const text = readFileSync(markdownFile, "utf8");
  const hrefs = markdownHrefs(text).filter(isRelativeFileHref);
  const problems: Array<string> = [];
  for (const href of hrefs) {
    const cleanPath = stripFragmentAndQuery(href);
    if (cleanPath === "") continue;
    const candidate = resolve(dirname(markdownFile), cleanPath);
    if (!existsSync(candidate)) {
      problems.push(`${markdownFile}: dead link ${href}`);
      continue;
    }
    const realCandidate = realpathSync.native(candidate);
    if (!insideFolder(realCandidate, realRoot)) {
      problems.push(`${markdownFile}: link ${href} leaves ${realRoot}`);
      continue;
    }
    if (!lstatSync(realCandidate).isFile()) {
      problems.push(`${markdownFile}: link ${href} is not a regular file`);
    }
  }
  return problems;
}

function skillMarkdownFiles(folder: string): ReadonlyArray<string> {
  if (!existsSync(folder)) return [];
  return readdirSync(folder, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.endsWith(".md"))
    .map((entry) => join(folder, entry.name))
    .sort();
}

describe("deck-design skill shape", () => {
  test("both plugin manifests parse and list ./skills/deck-design", () => {
    const problems = expectedManifestPaths.flatMap((manifestPath) =>
      manifestProblems(manifestPath),
    );
    expect(problems).toEqual([]);
  });

  test("both skill symlinks are relative and resolve to packages/deck-kit/skills/deck-design", () => {
    const problems = expectedSymlinkPaths.flatMap((linkPath) =>
      symlinkProblems(linkPath, skillFolder),
    );
    expect(problems).toEqual([]);
  });

  test("every expected skill Markdown file exists and every relative link resolves inside deck-kit", () => {
    const files = skillMarkdownFiles(skillFolder);
    const names = files.map((file) => relative(skillFolder, file));
    expect(names).toEqual([...expectedSkillFiles]);

    const allHrefs = files.flatMap((file) =>
      markdownHrefs(readFileSync(file, "utf8")).filter(isRelativeFileHref),
    );
    expect(allHrefs.length).toBeGreaterThan(0);

    const problems = files.flatMap((file) =>
      markdownLinkProblems(file, packageRoot),
    );
    expect(problems).toEqual([]);
  });
});

describe("deck-design skill guards class checks", () => {
  test("manifest guard accepts valid manifests and refuses missing or malformed skills entries", () => {
    const dir = testFolder("deck-skill-manifest-");
    try {
      const validFile = join(dir, "valid.json");
      writeFileSync(
        validFile,
        JSON.stringify({ name: "deck-kit", skills: ["./skills/deck-design"] }),
      );
      expect(manifestProblems(validFile)).toEqual([]);

      const badCases: ReadonlyArray<readonly [string, string, string]> = [
        ["invalid-json.json", "{ not json", "is not valid JSON"],
        [
          "no-skills.json",
          JSON.stringify({ name: "deck-kit" }),
          "has no skills array",
        ],
        [
          "empty-skills.json",
          JSON.stringify({ name: "deck-kit", skills: [] }),
          "does not list ./skills/deck-design",
        ],
        [
          "other-skill.json",
          JSON.stringify({ name: "deck-kit", skills: ["./skills/other"] }),
          "does not list ./skills/deck-design",
        ],
        [
          "non-string-skill.json",
          JSON.stringify({
            name: "deck-kit",
            skills: [42, "./skills/deck-design"],
          }),
          "has a non-string entry in skills",
        ],
      ];
      for (const [name, content, message] of badCases) {
        const file = join(dir, name);
        writeFileSync(file, content);
        expect(manifestProblems(file).join("\n")).toContain(message);
      }
      expect(manifestProblems(join(dir, "missing.json")).join("\n")).toContain(
        "does not exist",
      );
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("symlink guard accepts relative symlinks to target and refuses broken, absolute, wrong-target, and plain folders", () => {
    const dir = testFolder("deck-skill-symlink-");
    try {
      const target = join(dir, "packages", "deck-kit", "skills", "deck-design");
      const wrongTarget = join(dir, "packages", "deck-kit", "skills", "other");
      const linksDir = join(dir, ".claude", "skills");
      mkdirSync(target, { recursive: true });
      mkdirSync(wrongTarget, { recursive: true });
      mkdirSync(linksDir, { recursive: true });

      const validLink = join(linksDir, "valid");
      symlinkSync("../../packages/deck-kit/skills/deck-design", validLink);
      expect(symlinkProblems(validLink, target)).toEqual([]);

      const brokenLink = join(linksDir, "broken");
      symlinkSync("../../packages/deck-kit/skills/missing", brokenLink);
      expect(symlinkProblems(brokenLink, target).length).toBeGreaterThan(0);

      const absoluteLink = join(linksDir, "absolute");
      symlinkSync(target, absoluteLink);
      expect(symlinkProblems(absoluteLink, target).length).toBeGreaterThan(0);

      const wrongLink = join(linksDir, "wrong");
      symlinkSync("../../packages/deck-kit/skills/other", wrongLink);
      expect(symlinkProblems(wrongLink, target).length).toBeGreaterThan(0);

      const plainDir = join(linksDir, "plain");
      mkdirSync(plainDir);
      expect(symlinkProblems(plainDir, target).length).toBeGreaterThan(0);

      expect(
        symlinkProblems(join(linksDir, "absent"), target).length,
      ).toBeGreaterThan(0);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  test("markdown link guard parses real links, ignores code and external URLs, and refuses dead or escaping links", () => {
    const dir = testFolder("deck-skill-links-");
    try {
      const root = join(dir, "deck-kit");
      const skillDir = join(root, "skills", "deck-design");
      mkdirSync(skillDir, { recursive: true });
      writeFileSync(join(root, "GLOSSARY.md"), "# Glossary\n");
      writeFileSync(join(skillDir, "gates.md"), "# Gates\n");
      writeFileSync(join(dir, "outside.md"), "# Outside\n");
      mkdirSync(join(skillDir, "subdir"));

      const validDoc = join(skillDir, "valid.md");
      writeFileSync(
        validDoc,
        [
          "See [gates](gates.md), [anchor](./gates.md#section), [query](gates.md?v=1),",
          "and [glossary](../../GLOSSARY.md).",
          "External [site](https://example.com) and [hash](#local) are skipped.",
          "Inline `[dead-inline](nope.md)` is not a link.",
          "```markdown",
          "[dead-fence](nope.md)",
          "```",
        ].join("\n"),
      );
      expect(markdownLinkProblems(validDoc, root)).toEqual([]);

      const badLinks: ReadonlyArray<readonly [string, string]> = [
        ["dead.md", "See [missing](does-not-exist.md)."],
        ["escape.md", "See [outside](../../../outside.md)."],
        ["dir.md", "See [folder](subdir)."],
      ];
      for (const [name, content] of badLinks) {
        const doc = join(skillDir, name);
        writeFileSync(doc, content);
        expect(markdownLinkProblems(doc, root).length).toBeGreaterThan(0);
      }
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
