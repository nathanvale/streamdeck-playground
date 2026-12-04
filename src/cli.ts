import { runProcess } from "agent-cli-kernel";
import { programsAddon } from "agent-cli-kernel/addons/programs";
import { streamdeckContract } from "./commands.ts";

const contract = streamdeckContract(process.env);

await runProcess(contract, {
  addons: { programs: programsAddon() },
})(process.argv.slice(2));
