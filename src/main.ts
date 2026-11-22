#!/usr/bin/env bun
import { COMMANDS } from "./cli/commands.ts";
import { runProcess } from "./cli/run.ts";

await runProcess(COMMANDS);
