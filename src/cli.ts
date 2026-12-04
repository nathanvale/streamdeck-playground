import { runProcess } from "agent-cli-kernel";
import { streamdeckCli } from "./commands.ts";

const argv = process.argv.slice(2);
const { contract, setup } = streamdeckCli(process.env, argv);

await runProcess(contract, setup)(argv);
