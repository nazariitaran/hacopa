import { describe, expect, test } from "bun:test";
import {
  chmodSync,
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { COMMANDS } from "../../src/cli/commands/index.ts";
import { BUILT_IN_COMMANDS } from "../../src/cli/registry.ts";
import { isHacopaStub } from "../../src/core/agent-skill.ts";
import { ERROR_CODES, exitCodeOf } from "../../src/core/errors.ts";
import { freshHome, workFolder } from "../workspace.ts";
import {
  codeBlocks,
  finalHacopaCall,
  frontMatter,
  hacopaCalls,
  LINKED_SKILL_PATH,
  PARTS,
  partText,
  type ShellLine,
  shellLines,
  skillText,
  stubText,
} from "./skill-file.ts";

const MAIN = join(import.meta.dir, "../../src/main.ts");
const TEXT = skillText();
const LINES = shellLines(TEXT);
const STUB = stubText();
// An agent's shell cuts a longer output.
const MOST_CHARACTERS = 30_000;

describe("the skill's stub", () => {
  test("has name and description front matter and sends the agent to skill show", () => {
    const fields = frontMatter(STUB);
    expect(fields.name).toBe("hacopa");
    expect(fields.description?.length ?? 0).toBeGreaterThan(0);
    expect(isHacopaStub(STUB)).toBe(true);
    expect(STUB).toContain("run `hacopa skill show`");
    expect(STUB.endsWith("\n")).toBe(true);
  });

  test("is what .claude/skills/hacopa holds", () => {
    expect(readFileSync(LINKED_SKILL_PATH, "utf8")).toBe(STUB);
  });
});

describe("the skill's parts", () => {
  test("each part is a markdown page well under what a shell keeps", () => {
    for (const part of PARTS) {
      const text = partText(part.path);
      expect({ part: part.name, heading: text.startsWith("# hacopa") }).toEqual({
        part: part.name,
        heading: true,
      });
      expect(text.length).toBeLessThan(MOST_CHARACTERS);
      expect(text.endsWith("\n")).toBe(true);
    }
  });

  test("puts every hacopa command line in an sh block", () => {
    const elsewhere = codeBlocks(TEXT)
      .filter((block) => block.lang !== "sh")
      .flatMap((block) => block.lines.filter((line) => hacopaCalls(line).length > 0));
    expect(elsewhere).toEqual([]);
  });

  test("runs every shipped command in an example", () => {
    const calls = LINES.flatMap((line) => hacopaCalls(line.shell));
    const shipped = COMMANDS.filter((command) => command.hidden !== true);
    const names = [...BUILT_IN_COMMANDS, ...shipped].map((command) => command.name);
    const missing = names.filter(
      (name) =>
        !calls.some((call) => call === `hacopa ${name}` || call.startsWith(`hacopa ${name} `)),
    );
    expect(missing).toEqual([]);
  });

  test("runs no hidden command", () => {
    const calls = LINES.flatMap((line) => hacopaCalls(line.shell));
    const hidden = COMMANDS.filter((command) => command.hidden === true).map((c) => c.name);
    expect(hidden).not.toEqual([]);
    const used = hidden.filter((name) =>
      calls.some((call) => call === `hacopa ${name}` || call.startsWith(`hacopa ${name} `)),
    );
    expect(used).toEqual([]);
  });

  test("names every error code with its exit code", () => {
    const rows = new Map(
      [...TEXT.matchAll(/^\| `([a-z-]+)` \| (\d) \|/gm)].map((m) => [m[1], Number(m[2])]),
    );
    expect(Object.fromEntries(rows)).toEqual(
      Object.fromEntries(ERROR_CODES.map((code) => [code, exitCodeOf(code)])),
    );
  });
});

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

const TEMP = canonical(tmpdir());
const REAL_DATA = join(canonical(homedir()), ".hacopa");

const bash = Bun.which("bash");
const jq = Bun.which("jq");
if (bash === null || jq === null) {
  console.warn("the skill examples are skipped: they need bash and jq on PATH");
}

type Outcome = { exit: number; stdout: string; stderr: string };

/**
 * Runs the lines in order under one bash, in an empty working folder with a data folder of the
 * test's own and a temporary HOME, and gives each line's exit status and output.
 */
async function runLines(lines: readonly ShellLine[]) {
  const home = freshHome();
  const work = canonical(workFolder("work"));
  const out = workFolder("out");
  const bin = workFolder("bin");
  writeFileSync(join(bin, "hacopa"), `#!/bin/sh\nexec "${process.execPath}" "${MAIN}" "$@"\n`);
  chmodSync(join(bin, "hacopa"), 0o755);
  const script = [
    "set -o pipefail",
    // An empty HACOPA_HOME counts as unset, which is the real data folder: nothing runs without one.
    `[ -n "$HACOPA_HOME" ] && [ -d "$HACOPA_HOME" ] || { echo "HACOPA_HOME is not a folder" >&2; exit 1; }`,
    `cd "${work}" || exit 1`,
    ...lines.map(
      (line, n) =>
        `{ ${line.shell}\n} >"${out}/${n}.out" 2>"${out}/${n}.err"; echo $? >"${out}/${n}.exit"`,
    ),
  ].join("\n");
  const child = Bun.spawn([bash ?? "bash", "-c", script], {
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: workFolder("home"),
      TMPDIR: TEMP,
      HACOPA_HOME: home,
    },
    stdout: "ignore",
    stderr: "pipe",
  });
  const [stderr, exitCode] = await Promise.all([new Response(child.stderr).text(), child.exited]);
  // A line whose files are missing never ran: bash stopped before it.
  const read = (name: string) => {
    const path = join(out, name);
    return existsSync(path) ? readFileSync(path, "utf8") : undefined;
  };
  const outcomes: (Outcome | undefined)[] = lines.map((_, n) => {
    const exit = read(`${n}.exit`);
    if (exit === undefined) return undefined;
    return {
      exit: Number(exit.trim()),
      stdout: read(`${n}.out`) ?? "",
      stderr: read(`${n}.err`) ?? "",
    };
  });
  return { exitCode, stderr, home, work, outcomes };
}

function errorOf(stderr: string): { code?: string; details?: { rule?: string } } {
  try {
    return (JSON.parse(stderr) as { error: { code?: string; details?: { rule?: string } } }).error;
  } catch {
    return {};
  }
}

describe.skipIf(bash === null || jq === null)("the skill's examples", () => {
  // Every line starts the CLI afresh, so the run outlasts the default timeout under load.
  test("each line exits as the file states, and the working directory stays empty", async () => {
    const run = await runLines(LINES);
    expect({ exitCode: run.exitCode, stderr: run.stderr }).toEqual({ exitCode: 0, stderr: "" });

    expect(canonical(run.home).startsWith(`${TEMP}/`)).toBe(true);
    expect(relative(REAL_DATA, canonical(run.home)).startsWith("..")).toBe(true);
    expect(readdirSync(run.home).length).toBeGreaterThan(0);

    const results = LINES.map((line, n) => {
      const outcome = run.outcomes[n] ?? { exit: -1, stdout: "", stderr: "" };
      const error = errorOf(outcome.stderr);
      return {
        line: line.shell,
        exit: outcome.exit,
        ...(line.code === undefined ? {} : { code: error.code }),
        ...(line.rule === undefined ? {} : { rule: error.details?.rule }),
      };
    });
    expect(results).toEqual(
      LINES.map((line) => ({
        line: line.shell,
        exit: line.exit,
        ...(line.code === undefined ? {} : { code: line.code }),
        ...(line.rule === undefined ? {} : { rule: line.rule }),
      })),
    );

    LINES.forEach((line, n) => {
      const outcome = run.outcomes[n];
      if (outcome === undefined || finalHacopaCall(line.shell) === undefined) return;
      if (line.exit === 0) {
        expect({ line: line.shell, stderr: outcome.stderr }).toEqual({
          line: line.shell,
          stderr: "",
        });
        expect(() => JSON.parse(outcome.stdout)).not.toThrow();
      } else {
        expect({ line: line.shell, stdout: outcome.stdout }).toEqual({
          line: line.shell,
          stdout: "",
        });
        expect(Object.keys(JSON.parse(outcome.stderr).error)).toEqual([
          "code",
          "message",
          "details",
        ]);
      }
    });

    expect(readdirSync(run.work)).toEqual([]);
  }, 120_000);
});
