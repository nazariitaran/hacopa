import { expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { runPty, stripSequences } from "../pty.ts";

const REPO = join(import.meta.dir, "../../..");
const GALLERY = join(REPO, "scripts/widget-gallery.tsx");
// The hostile title, drawn with its OSC 52 and colour sequences stripped; one run with no space.
const TITLE = "ClipboardRed";

// biome-ignore lint/suspicious/noControlCharactersInRegex: it matches a cursor move.
const CURSOR_MOVE = /\x1b\[\d+;\d+H/g;

/** The bytes from the cursor move before `at` to the next one: what is written for that stretch. */
function titleWrite(output: string, at: number): string {
  let from = 0;
  let to = output.length;
  for (const match of output.matchAll(CURSOR_MOVE)) {
    if (match.index < at) from = match.index;
    else {
      to = match.index;
      break;
    }
  }
  return output.slice(from, to);
}

function galleryEnv(): Record<string, string> {
  const base = process.env.HACOPA_HOME;
  if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  const env: Record<string, string> = {};
  for (const [key, value] of Object.entries(process.env)) {
    if (value !== undefined && key !== "DEV") env[key] = value;
  }
  env.HACOPA_HOME = mkdtempSync(join(base, "gallery-"));
  return env;
}

test("the bytes written for a title that holds OSC 52 and colour sequences hold neither", async () => {
  const run = await runPty({
    argv: [process.execPath, GALLERY, "dark"],
    env: galleryEnv(),
    cwd: REPO,
    cols: 100,
    rows: 30,
    actions: [{ after: TITLE, delay: 100, run: (session) => session.write("q") }],
    timeoutMs: 20_000,
  });
  expect(run.exitCode).toBe(0);
  const start = run.output.indexOf(TITLE);
  expect(start).toBeGreaterThan(0);
  expect(stripSequences(run.output)).toContain(`${TITLE} list`);
  const written = titleWrite(run.output, start);
  expect(stripSequences(written)).toStartWith(`┌─${TITLE} list─`);
  expect(written).not.toContain("\x1b]");
  expect(run.output).not.toContain("\x1b]52");
  expect(run.output).not.toContain("\x1b[31m");
}, 30_000);
