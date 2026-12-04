import { runProcess } from "agent-cli-kernel";
import { streamdeckCli } from "./commands.ts";

const { contract, setup } = streamdeckCli(process.env);

await runProcess(contract, setup)(process.argv.slice(2));
