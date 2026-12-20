#!/usr/bin/env -S NODE_ENV=production bun --no-env-file
import { COMMANDS } from "./cli/commands/index.ts";
import { runProcess } from "./cli/run.ts";
import { tuiLine } from "./cli/tui-line.ts";

const tui = process.stdout.isTTY ? tuiLine(process.argv.slice(2), COMMANDS) : undefined;
if (tui !== undefined) {
  // With DEV=true, OpenTUI's React binding loads React DevTools, which opens a WebSocket.
  delete process.env.DEV;
  const { runTui } = await import("./tui/main.tsx");
  await runTui(process.env, tui);
} else {
  await runProcess(COMMANDS);
}
