import { cp, mkdir } from "node:fs/promises";
import { resolve } from "node:path";

const source = resolve(
  import.meta.dirname,
  "../plugin/com.example.wikideck.sdPlugin",
);
const output = resolve(
  import.meta.dirname,
  "../dist/com.example.wikideck.sdPlugin",
);
await cp(source, output, { recursive: true });
await mkdir(resolve(output, "bin"), { recursive: true });
const result = await Bun.build({
  entrypoints: [resolve(import.meta.dirname, "../plugin/plugin.ts")],
  target: "node",
  format: "esm",
  outdir: resolve(output, "bin"),
  naming: "plugin.js",
  define: {
    "process.env.WIKI_DECK_BUN": JSON.stringify(process.execPath),
    "process.env.WIKI_DECK_CLI": JSON.stringify(
      resolve(import.meta.dirname, "../src/cli.ts"),
    ),
  },
});
if (!result.success) throw new Error("plugin-build");
