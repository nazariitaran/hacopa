// Preloaded into a TUI run by pty.test.ts: on exit, records which React builds the run loaded and
// how many performance measures it left behind, and whether a `.env` file of the working folder
// reached the environment.
import { writeFileSync } from "node:fs";

const report = process.env.HACOPA_PROBE_REPORT;
if (report === undefined) throw new Error("HACOPA_PROBE_REPORT names the report file");

process.on("exit", () => {
  const reactFiles = Object.keys(require.cache).filter((file) =>
    /node_modules\/(react|react-reconciler)\/cjs\//.test(file),
  );
  const measures = performance.getEntriesByType("measure").length;
  const dotenv = process.env.HACOPA_PROBE_DOTENV ?? null;
  writeFileSync(report, JSON.stringify({ reactFiles, measures, dotenv }));
});
