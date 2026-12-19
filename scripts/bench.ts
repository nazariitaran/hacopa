// The speed budgets in `bench/`: each file runs alone in its own `bun test` process, one after
// another, so no other test shares the machine with it. A file that fails runs once more and fails
// the bench only if it fails again.
// Usage: bun scripts/bench.ts [part of a file's path]
import { join, relative } from "node:path";

const REPO = join(import.meta.dir, "..");
// Far past any file's run: a test cut off by bun's default limit would read as a missed budget.
const TEST_TIMEOUT_MS = 60_000;
const filter = process.argv[2] ?? "";
const files = [...new Bun.Glob("bench/**/*.test.{ts,tsx}").scanSync({ cwd: REPO })]
  .filter((file) => file.includes(filter))
  .sort();
if (files.length === 0) {
  console.error(`no bench file matches "${filter}"`);
  process.exit(2);
}

async function run(file: string): Promise<boolean> {
  const child = Bun.spawn(
    [process.execPath, "test", "--timeout", String(TEST_TIMEOUT_MS), `./${file}`],
    {
      cwd: REPO,
      stdin: "ignore",
      stdout: "pipe",
      stderr: "pipe",
    },
  );
  const [stdout, stderr, exitCode] = await Promise.all([
    child.stdout.text(),
    child.stderr.text(),
    child.exited,
  ]);
  // The budget lines are the tests' own output; bun's report is shown only for a failure.
  const lines = stdout
    .trim()
    .split("\n")
    .filter((line) => line.length > 0 && !line.startsWith("bun test "));
  for (const line of lines) console.log(`  ${line}`);
  if (exitCode !== 0) console.log(stderr.trim());
  return exitCode === 0;
}

const started = performance.now();
const failed: string[] = [];
for (const file of files) {
  const fileStarted = performance.now();
  console.log(relative("bench", file));
  const passed = await run(file);
  console.log(`  (${((performance.now() - fileStarted) / 1000).toFixed(1)} s)`);
  if (passed) continue;
  console.log(`again: ${relative("bench", file)}`);
  if (!(await run(file))) failed.push(file);
}
const total = ((performance.now() - started) / 1000).toFixed(1);
console.log(
  failed.length === 0
    ? `Speed budgets met (${files.length} files, ${total} s)`
    : `Speed budgets missed in ${failed.join(", ")} (${total} s)`,
);
process.exitCode = failed.length === 0 ? 0 : 1;
