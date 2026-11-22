import { runCli } from "./cli/run.ts";

if (process.argv.length > 2) {
  runCli();
} else {
  await import("./tui/main.tsx");
}
