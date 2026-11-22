import { COMMANDS } from "../../src/cli/commands.ts";
import { runProcess } from "../../src/cli/run.ts";
import { TEST_COMMANDS } from "./harness.ts";

await runProcess([...COMMANDS, ...TEST_COMMANDS]);
