#!/usr/bin/env bun
import { COMMANDS } from "./cli/commands.ts";
import { runProcess } from "./cli/run.ts";

/** The TUI's arguments: none, or only `--project <name>`; undefined for a line the CLI runs. */
function tuiArguments(args: readonly string[]): { project?: string } | undefined {
  const [first, second] = args;
  if (first === undefined) return {};
  if (args.length === 2 && first === "--project" && second) return { project: second };
  const name = first.startsWith("--project=") ? first.slice("--project=".length) : "";
  return args.length === 1 && name !== "" ? { project: name } : undefined;
}

const tui = process.stdout.isTTY ? tuiArguments(process.argv.slice(2)) : undefined;
if (tui !== undefined) {
  // With DEV=true, OpenTUI's React binding loads React DevTools, which opens a WebSocket.
  delete process.env.DEV;
  const { runTui } = await import("./tui/main.tsx");
  await runTui(process.env, tui);
} else {
  await runProcess(COMMANDS);
}
