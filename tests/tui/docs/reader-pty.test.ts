import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { createPage } from "../../../src/service/pages.ts";
import { setProjectSetting } from "../../../src/service/project-settings.ts";
import { createProject, openProject } from "../../../src/service/projects.ts";
import { workFolder } from "../../workspace.ts";
import { runPty, stripSequences } from "../pty.ts";

const MAIN = join(import.meta.dir, "../../../src/main.ts");
const OSC_52 = "\x1b]52;c;aGFja2Vk\x07";
const OSC_8 = "\x1b]8;;https://evil.example\x07";
const TITLE = "\x1b]0;pwned\x07";
const RED = "\x1b[31m";
const RESET = "\x1b[0m";
// One run of text with no space, so it arrives in one piece however the frame is written.
const SHOWN = "Readerpage";

const BODY = [
  `# Heading ${OSC_52}${RED}red${RESET}${TITLE}`,
  "",
  `${SHOWN} paragraph ${OSC_8}link${OSC_8} and ${OSC_52}copy`,
  "",
  "```",
  `code ${TITLE}${OSC_52}line`,
  "```",
  "",
  "| cell |",
  "|---|",
  `| ${OSC_8}in ${RED}a${RESET} cell |`,
  "",
  // An ESC sequence holds a bracket, which would end the link's text, so these are the 8-bit forms.
  "[link \x9d52;c;aGFja2Vk\x9ctext\x9b31m](https://x.y)",
].join("\n");

function newHome(): string {
  const base = process.env.HACOPA_HOME;
  if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(base, "reader-pty-"));
}

test("the bytes written for a page holding escape sequences hold no OSC sequence", async () => {
  const home = newHome();
  const env = { HACOPA_HOME: home };
  const cwd = workFolder("demo");
  const { project } = await createProject({ cwd, env, name: "demo" });
  const handle = await openProject(project, env);
  try {
    await createPage(handle, { name: "Hostile", folder: "", body: BODY });
    await setProjectSetting(handle, { key: "startupPage", value: "docs" }, env);
  } finally {
    await handle.close();
  }
  const childEnv: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "DEV") childEnv[key] = value;
  }
  childEnv.HACOPA_HOME = home;
  const run = await runPty({
    argv: [process.execPath, MAIN],
    env: childEnv,
    cwd,
    cols: 100,
    rows: 30,
    actions: [{ after: SHOWN, delay: 100, run: (session) => session.write("q") }],
    timeoutMs: 20_000,
  });
  expect(run.exitCode).toBe(0);
  const { output } = run;
  const start = output.indexOf(SHOWN);
  expect(start).toBeGreaterThan(0);
  // From the frame that first draws the page up to the app's exit, past OpenTUI's start-up queries.
  const exit = output.indexOf("\x1b[?1049l", start);
  const page = output.slice(output.lastIndexOf("\x1b[?2026h", start), exit < 0 ? undefined : exit);
  const drawn = stripSequences(page);
  for (const text of [
    "Heading red",
    `${SHOWN} paragraph link and copy`,
    "code line",
    "in a cell",
    "link text",
  ]) {
    expect(drawn).toContain(text);
  }
  // OpenTUI sets the pointer's shape itself with OSC 22; the page's cells bring no OSC of their own.
  // biome-ignore lint/suspicious/noControlCharactersInRegex: it finds OSC sequences.
  const oscs = new Set([...page.matchAll(/\x1b\](\d*)/g)].map((match) => match[1]));
  expect([...oscs].filter((number) => number !== "22")).toEqual([]);
  expect(output).not.toContain("52;c;aGFja2Vk");
  expect(output).not.toContain("evil.example");
  expect(output).not.toContain("pwned");
  // No 8-bit control either: the C1 forms of CSI, OSC and ST.
  expect(output).not.toMatch(/[\x9b\x9c\x9d]/);
}, 30_000);
