import { causes, commands } from "./commands.ts";
import { contractFor, runProcess } from "agent-cli-kernel";

const contract = contractFor({
  cli: "streamdeck-playground",
  commands,
  causes,
  installedAddons: [],
});

await runProcess(contract)(process.argv.slice(2));
