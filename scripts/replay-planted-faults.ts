import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { refusalDocsUrl, runEntry } from "./refusal-entry.ts";
import { decodeStrict } from "./strict-text.ts";

export type FaultEdit = {
  readonly file: string;
  readonly find: string;
  readonly replace: string;
};

export type FaultCommand = {
  readonly argv: ReadonlyArray<string>;
  readonly output: string;
};

export type PlantedFault = {
  readonly id: string;
  readonly edits: ReadonlyArray<FaultEdit>;
  readonly tests: ReadonlyArray<string>;
  readonly red: ReadonlyArray<string>;
  readonly command?: FaultCommand;
};

export type FaultVerdict = {
  readonly id: string;
  readonly ok: boolean;
  readonly red: ReadonlyArray<string>;
  readonly missing: ReadonlyArray<string>;
  readonly detail: string;
};

const copied = [
  ".fallowrc.json",
  "fallow-deck-kit-rules.json",
  "recorded-hits",
  "eslint.config.mjs",
  "config",
  "biome.json",
  "fixtures",
  "packages",
  "plugin",
  "src",
  "tests",
  "scripts",
  "bunfig.toml",
  "package.json",
  "tsconfig.json",
  "tsconfig.base.json",
  "bun.lock",
];
const skipped = new Set(["node_modules", "logs", ".fallow", ".git"]);
const workspaceLink = "deck-kit";

function isText(value: unknown): value is string {
  return typeof value === "string" && value !== "";
}

function isTexts(value: unknown): value is ReadonlyArray<string> {
  return Array.isArray(value) && value.every(isText) && value.length > 0;
}

function fieldsOf(value: unknown): Map<string, unknown> {
  const fields = new Map<string, unknown>();
  if (typeof value !== "object" || value === null) return fields;
  for (const name of Object.keys(value))
    fields.set(name, Reflect.get(value, name));
  return fields;
}

function isEdit(value: unknown): value is FaultEdit {
  const fields = fieldsOf(value);
  return (
    isText(fields.get("file")) &&
    isText(fields.get("find")) &&
    typeof fields.get("replace") === "string"
  );
}

function isCommand(value: unknown): value is FaultCommand {
  const fields = fieldsOf(value);
  return isTexts(fields.get("argv")) && isText(fields.get("output"));
}

function isFault(value: unknown): value is PlantedFault {
  const fields = fieldsOf(value);
  const edits = fields.get("edits");
  const command = fields.get("command");
  const named =
    command === undefined
      ? isTexts(fields.get("tests")) && isTexts(fields.get("red"))
      : isCommand(command);
  return (
    isText(fields.get("id")) &&
    Array.isArray(edits) &&
    edits.length > 0 &&
    edits.every(isEdit) &&
    named
  );
}

export function readFaults(text: string): ReadonlyArray<PlantedFault> {
  const parsed: unknown = JSON.parse(text);
  if (!Array.isArray(parsed) || !parsed.every(isFault))
    throw new Error("The planted fault list is not a list of faults.");
  return parsed;
}

export function failedTitles(output: string): ReadonlyArray<string> {
  return output
    .split("\n")
    .filter((line) => line.startsWith("(fail) "))
    .map((line) => line.slice("(fail) ".length).replace(/ \[[\d.]+ms\]$/, ""));
}

function copyTree(from: string, to: string): void {
  for (const entry of copied) {
    const source = join(from, entry);
    if (!existsSync(source)) continue;
    cpSync(source, join(to, entry), {
      recursive: true,
      filter: (path) => !skipped.has(path.slice(path.lastIndexOf("/") + 1)),
    });
  }
  const modules = join(to, "node_modules");
  mkdirSync(modules);
  for (const name of readdirSync(join(from, "node_modules")))
    if (name !== workspaceLink)
      symlinkSync(join(from, "node_modules", name), join(modules, name));
  symlinkSync(join(to, "packages", "deck-kit"), join(modules, workspaceLink));
}

type Run = { readonly output: string; readonly exitCode: number };

function tempOf(copy: string): string {
  return `${copy}-temp`;
}

function decodeBytes(bytes: Uint8Array, label: string): string {
  const decoded = decodeStrict(bytes);
  if (decoded.kind !== "ok")
    throw new Error(
      `${label} is not valid UTF-8 text: ${decoded.cause.message}`,
    );
  return decoded.text;
}

function readUtf8(path: string): string {
  return decodeBytes(readFileSync(path), path);
}

function runIn(copy: string, argv: ReadonlyArray<string>): Run {
  const temp = tempOf(copy);
  mkdirSync(temp, { recursive: true });
  const run = Bun.spawnSync([...argv], {
    cwd: copy,
    env: { ...process.env, TMPDIR: temp },
  });
  return {
    output: `${decodeBytes(run.stdout, `${argv.join(" ")} stdout`)}\n${decodeBytes(run.stderr, `${argv.join(" ")} stderr`)}`,
    exitCode: run.exitCode,
  };
}

function runTests(copy: string, tests: ReadonlyArray<string>): string {
  return runIn(copy, ["bun", "test", ...tests]).output;
}

function plantEdit(copy: string, edit: FaultEdit): () => void {
  const path = join(copy, edit.file);
  const original = readUtf8(path);
  if (original.split(edit.find).length !== 2)
    throw new Error(
      `${edit.file}: a fault's find text must occur exactly once.`,
    );
  writeFileSync(
    path,
    original.replace(edit.find, () => edit.replace),
  );
  return () => {
    writeFileSync(path, original);
  };
}

function plant(copy: string, fault: PlantedFault): () => void {
  const restores: Array<() => void> = [];
  try {
    for (const edit of fault.edits) restores.push(plantEdit(copy, edit));
  } catch (error) {
    for (const restore of restores.reverse()) restore();
    throw error;
  }
  return () => {
    for (const restore of restores.reverse()) restore();
  };
}

export function replayFault(copy: string, fault: PlantedFault): FaultVerdict {
  const restore = plant(copy, fault);
  try {
    if (fault.command !== undefined) {
      const ran = runIn(copy, fault.command.argv);
      const seen =
        ran.exitCode !== 0 && ran.output.includes(fault.command.output);
      return {
        id: fault.id,
        ok: seen,
        red: seen ? [fault.command.output] : [],
        missing: seen ? [] : [fault.command.output],
        detail: seen
          ? `exit ${String(ran.exitCode)}`
          : "the command passed or did not name the fault",
      };
    }
    const output = runTests(copy, fault.tests);
    const red = failedTitles(output);
    const missing = fault.red.filter(
      (title) => !red.some((failed) => failed.includes(title)),
    );
    const detail =
      output
        .split("\n")
        .find((line) => line.startsWith("error:"))
        ?.trim() ?? "";
    return { id: fault.id, ok: missing.length === 0, red, missing, detail };
  } finally {
    restore();
  }
}

export function replayAll(
  root: string,
  faults: ReadonlyArray<PlantedFault>,
): ReadonlyArray<FaultVerdict> {
  const scratch = mkdtempSync(join(tmpdir(), "planted-faults-"));
  try {
    copyTree(root, scratch);
    const tests = [...new Set(faults.flatMap((fault) => fault.tests))];
    const baseline =
      tests.length === 0 ? [] : failedTitles(runTests(scratch, tests));
    if (baseline.length > 0)
      throw new Error(
        `The tests fail before any fault is planted: ${baseline.join(", ")}.`,
      );
    const commands = new Set(
      faults.flatMap((fault) =>
        fault.command === undefined ? [] : [fault.command.argv.join(" ")],
      ),
    );
    for (const argv of commands)
      if (runIn(scratch, argv.split(" ")).exitCode !== 0)
        throw new Error(
          `The command fails before any fault is planted: ${argv}.`,
        );
    return faults.map((fault) => replayFault(scratch, fault));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
    rmSync(tempOf(scratch), { recursive: true, force: true });
  }
}

function loadFaultFiles(root: string): ReadonlyArray<PlantedFault> {
  const mainFile = join(root, "tests", "planted-faults.json");
  const faults = [...readFaults(readUtf8(mainFile))];
  const extraDir = join(root, "tests", "planted-faults");
  if (existsSync(extraDir)) {
    const names = readdirSync(extraDir)
      .filter((name) => name.endsWith(".json"))
      .sort();
    for (const name of names)
      faults.push(...readFaults(readUtf8(join(extraDir, name))));
  }
  return faults;
}

if (import.meta.main) {
  await runEntry(
    {
      check: "fault-replay",
      repair:
        "fix the fault definition or failing baseline test named above, then run bun run fault-replay again from the repository root.",
      docs: refusalDocsUrl({ page: "test-run" }),
    },
    () => {
      const root = resolve(import.meta.dir, "..");
      const only = process.argv[2];
      const faults = loadFaultFiles(root).filter(
        (fault) => only === undefined || fault.id === only,
      );
      const verdicts = replayAll(root, faults);
      for (const verdict of verdicts)
        process.stdout.write(
          `${verdict.ok ? "red as expected" : "NOT RED"}  ${verdict.id}  ${verdict.ok ? verdict.red.join(" | ") : `missing: ${verdict.missing.join(" | ")}`}  [${verdict.detail}]\n`,
        );
      return verdicts.every((verdict) => verdict.ok) ? 0 : 1;
    },
  );
}
