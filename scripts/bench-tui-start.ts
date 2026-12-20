// Time from launch to first frame, under a pty: hacopa against a one-line OpenTUI app, interleaved,
// in a terminal that answers no query and in one that answers like a Kitty terminal.
// Usage: bun scripts/bench-tui-start.ts [runs] [docs-code]
// With docs-code, hacopa's project starts on the Docs page, whose first page holds a TypeScript
// code block, and the time to that page's code is shown too.
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createPage } from "../src/service/pages.ts";
import { setProjectSetting } from "../src/service/project-settings.ts";
import { createProject, openProject } from "../src/service/projects.ts";
import { median, runPty, timeOf } from "../tests/tui/pty.ts";

const REPO = join(import.meta.dir, "..");
const args = process.argv.slice(2);
const docsCode = args.includes("docs-code");
const runs = Number(args.find((arg) => arg !== "docs-code") ?? 10);
// hacopa's first frame comes within this much of the one-line app's.
const BUDGET_MS = 100;

const home = mkdtempSync(join(tmpdir(), "hacopa-bench-"));
const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined && key !== "DEV") env[key] = value;
}
env.HACOPA_HOME = home;
// A home folder with no coding agent in it, so the TUI asks nothing about its skill.
const user = mkdtempSync(join(tmpdir(), "hacopa-bench-user-"));
env.HOME = user;
// hacopa runs in a folder that opens a project, so it starts on its startup page.
const work = mkdtempSync(join(tmpdir(), "hacopa-bench-work-"));
const { project } = await createProject({ cwd: work, env: { HACOPA_HOME: home }, name: "bench" });
// The rule under the header marks hacopa's first frame: the header draws it before a project is
// open, and in one piece even when the frame comes as a change to a blank one.
const FIRST_FRAME = "─".repeat(8);
const KITTY_PUSH = "\x1b[>5u";
// The word the page's code block shows, which no other part of the first screen holds.
const CODE_WORD = "linesOfPage";
if (docsCode) {
  const handle = await openProject(project, { HACOPA_HOME: home });
  await setProjectSetting(handle, { key: "startupPage", value: "docs" }, { HACOPA_HOME: home });
  const body = [
    "# Code",
    "",
    "```ts",
    'import { readFile } from "node:fs/promises";',
    "",
    "// Counts the lines of a page.",
    `export async function ${CODE_WORD}(path: string): Promise<number> {`,
    '  const text = await readFile(path, "utf8");',
    '  return text.split("\\n").length;',
    "}",
    "```",
  ].join("\n");
  await createPage(handle, { name: "Code", body });
  await handle.close();
}

const APPS = [
  {
    name: "one-line",
    argv: [process.execPath, join(REPO, "scripts/one-line-app.tsx")],
    text: "one-line",
  },
  { name: "hacopa", argv: [process.execPath, join(REPO, "src/main.ts")], text: FIRST_FRAME },
];

/** Times from launch to the first frame and, on the Docs page, to the page's code. */
async function firstFrame(
  app: (typeof APPS)[number],
  kittyReplies: boolean,
): Promise<{ frame: number; code: number }> {
  const waitsForCode = docsCode && app.name === "hacopa";
  const after = [waitsForCode ? CODE_WORD : app.text];
  // As in tests/tui/pty.test.ts, ctrl+c waits until hacopa has set the terminal up.
  if (kittyReplies && app.name === "hacopa") after.push(KITTY_PUSH);
  const run = await runPty({
    argv: app.argv,
    env,
    cwd: app.name === "hacopa" ? work : REPO,
    kittyReplies,
    actions: [{ after, delay: 50, run: (session) => session.write("\x03") }],
  });
  const at = timeOf(run, app.text);
  const code = waitsForCode ? timeOf(run, CODE_WORD) : Number.NaN;
  if (run.exitCode !== 0 || Number.isNaN(at) || (waitsForCode && Number.isNaN(code))) {
    throw new Error(`${app.name} exited ${run.exitCode} ${run.signalCode}, first frame ${at}`);
  }
  return { frame: at, code };
}

const f = (n: number) => n.toFixed(1).padStart(6);
let met = true;
try {
  const mode = docsCode ? ", hacopa on the Docs page with a TypeScript block" : "";
  console.log(`bun ${Bun.version}, ${process.platform} ${process.arch}, ${runs} runs each${mode}`);
  for (const kittyReplies of [false, true]) {
    const kind = kittyReplies ? "answers like a Kitty terminal" : "answers no query";
    for (const app of APPS) await firstFrame(app, kittyReplies);
    const times = new Map(APPS.map((app) => [app.name, [] as number[]]));
    const codeTimes: number[] = [];
    for (let i = 0; i < runs; i++) {
      for (const app of APPS) {
        const { frame, code } = await firstFrame(app, kittyReplies);
        times.get(app.name)?.push(frame);
        if (!Number.isNaN(code)) codeTimes.push(code);
      }
    }
    console.log(`\nterminal ${kind}: first frame`);
    for (const [name, values] of times) {
      const stats = `median ${f(median(values))}  min ${f(Math.min(...values))}  max ${f(Math.max(...values))}`;
      console.log(`  ${name.padEnd(9)} ${stats} ms`);
    }
    if (codeTimes.length > 0) {
      const stats = `median ${f(median(codeTimes))}  min ${f(Math.min(...codeTimes))}  max ${f(Math.max(...codeTimes))}`;
      console.log(`  ${"code".padEnd(9)} ${stats} ms (hacopa's page with its code block)`);
    }
    const gap = median(times.get("hacopa") ?? []) - median(times.get("one-line") ?? []);
    met &&= gap <= BUDGET_MS;
    console.log(`  hacopa - one-line: ${gap.toFixed(1)} ms (budget ${BUDGET_MS} ms)`);
  }
  console.log(`\nbudget ${met ? "met" : "missed"}`);
} finally {
  rmSync(home, { recursive: true, force: true });
  rmSync(work, { recursive: true, force: true });
  rmSync(user, { recursive: true, force: true });
}
process.exitCode = met ? 0 : 1;
