import { causes, commands } from "./commands.ts";
import { contractFor, runProcess } from "agent-cli-kernel";
import { diagnosticsAddon } from "agent-cli-kernel/addons/diagnostics";

const cli = "streamdeck-playground";
const argv = process.argv.slice(2);

const contract = contractFor({
  cli,
  commands,
  causes,
  installedAddons: ["diagnostics"],
});

await runProcess(contract, {
  addons: {
    diagnostics: diagnosticsAddon({ cli, environment: process.env, argv }),
  },
})(argv);
