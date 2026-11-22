#!/usr/bin/env bun
import { COMMANDS } from "./cli/commands.ts";
import { runProcess } from "./cli/run.ts";

if (process.argv.length === 2 && process.stdout.isTTY) {
  // With DEV=true, OpenTUI's React binding loads React DevTools, which opens a WebSocket.
  delete process.env.DEV;
  const { runTui } = await import("./tui/main.tsx");
  await runTui();
} else {
  await runProcess(COMMANDS);
}
