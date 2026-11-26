import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildTicketFixture, type TicketFixture } from "../fixtures/tickets.ts";

const REPO = join(import.meta.dir, "../..");
const MAIN = join(REPO, "src/main.ts");
const RECORDER = join(import.meta.dir, "module-recorder.ts");
const PARSER = join(REPO, "src/core/markdown/");

const home = mkdtempSync(join(tmpdir(), "hacopa-closure-"));
const lists = mkdtempSync(join(tmpdir(), "hacopa-closure-lists-"));
let fixture: TicketFixture;
let runs = 0;

beforeAll(async () => {
  fixture = await buildTicketFixture({ home, tickets: 20 });
});
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(lists, { recursive: true, force: true });
});

/** The modules a process loads, as absolute paths. */
async function loadedModules(argv: readonly string[]): Promise<string[]> {
  const out = join(lists, `modules-${runs++}.txt`);
  const child = Bun.spawn([process.execPath, "--preload", RECORDER, ...argv], {
    cwd: REPO,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env, HACOPA_HOME: home, MODULE_LIST_FILE: out },
  });
  const [stderr, code] = await Promise.all([child.stderr.text(), child.exited]);
  expect(`${code} ${stderr}`).toBe("0 ");
  return readFileSync(out, "utf8").split("\n").filter(Boolean);
}

const parserModules = (modules: string[]) =>
  modules.filter((path) => path.startsWith(PARSER) && !path.endsWith("/syntax.md"));

/** OpenTUI, React, web-tree-sitter, and hacopa's highlighter must never load in the CLI. */
const HIGHLIGHTING =
  /\/node_modules\/(@opentui|react|web-tree-sitter)\/|\/src\/tui\/(highlighting\.ts|widgets\/markdown\/highlighter)/;
const highlightingModules = (modules: string[]) =>
  modules.filter((path) => HIGHLIGHTING.test(path));

describe("the CLI does not load the markdown parser", () => {
  test("the recorder sees the parser in a process that loads it", async () => {
    const modules = await loadedModules([join(REPO, "tests/core/markdown/hostile-one.ts"), "0"]);
    expect(parserModules(modules)).toContain(join(PARSER, "segments.ts"));
  });

  test("hacopa --version", async () => {
    const modules = await loadedModules([MAIN, "--version"]);
    expect(modules).toContain(MAIN);
    expect(parserModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  test("hacopa ticket list", async () => {
    const modules = await loadedModules([MAIN, "ticket", "list", "--project", fixture.name]);
    expect(modules).toContain(join(REPO, "src/cli/commands.ts"));
    expect(parserModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  // In order, each against the state the one before it left.
  test.each<string[]>([
    ["folder", "create", "guides/setup"],
    ["page", "create", "Install", "--folder", "guides", "--body", "-"],
    ["page", "list", "--folder", "guides"],
    ["page", "show", "Install"],
    ["page", "update", "Install", "--body", "# Install"],
    ["page", "rename", "Install", "Setup"],
    ["page", "move", "Setup", "--folder", "guides/setup"],
    ["folder", "list"],
    ["folder", "rename", "guides/setup", "linux"],
    ["folder", "move", "guides/linux", "--folder", ""],
    ["page", "delete", "Setup"],
    ["folder", "delete", "guides"],
  ])("hacopa %s %s", async (...line: string[]) => {
    const modules = await loadedModules([MAIN, ...line, "--project", fixture.name]);
    const handler = line[0] === "page" ? "src/cli/pages.ts" : "src/cli/folders.ts";
    expect(modules).toContain(join(REPO, handler));
    expect(parserModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  // In order, each against the state the one before it left.
  test.each<string[]>([
    ["milestone", "create", "Alpha", "--date", "2027-01-01"],
    ["milestone", "create", "Beta"],
    ["milestone", "list"],
    ["milestone", "show", "Alpha"],
    ["milestone", "rename", "Alpha", "Launch"],
    ["milestone", "date", "Launch", ""],
    ["milestone", "move", "Beta", "--before", "Launch"],
    ["ticket", "create", "--title", "Ship", "--milestone", "Launch"],
    ["ticket", "update", "1", "--milestone", "Beta"],
    ["ticket", "list", "--milestone", "Beta"],
    ["ticket", "show", "1"],
    ["milestone", "delete", "Beta"],
  ])("hacopa %s %s", async (...line: string[]) => {
    const modules = await loadedModules([MAIN, ...line, "--project", fixture.name]);
    const handler = line[0] === "milestone" ? "src/cli/milestones.ts" : "src/cli/tickets.ts";
    expect(modules).toContain(join(REPO, handler));
    expect(parserModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  // In order, each against the state the one before it left.
  test.each<string[]>([
    ["plan", "create", "Ship", "--include-milestone", "Launch", "--include", "1,2"],
    ["plan", "list"],
    ["plan", "show", "Ship"],
    ["plan", "update", "Ship", "--lanes", "assignee", "--include", "1", "--exclude", "2"],
    ["plan", "trace", "Ship", "1"],
    ["plan", "rename", "Ship", "Release"],
    ["plan", "delete", "Release"],
  ])("hacopa %s %s", async (...line: string[]) => {
    const modules = await loadedModules([MAIN, ...line, "--project", fixture.name]);
    expect(modules).toContain(join(REPO, "src/cli/plans.ts"));
    expect(parserModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  test("hacopa syntax", async () => {
    const modules = await loadedModules([MAIN, "syntax"]);
    expect(modules).toContain(join(REPO, "src/cli/syntax.ts"));
    expect(parserModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  test("hacopa page check loads the parser and no highlighting", async () => {
    const modules = await loadedModules([MAIN, "page", "check", "--project", fixture.name]);
    expect(modules).toContain(join(REPO, "src/cli/page-check.ts"));
    expect(parserModules(modules)).toContain(join(PARSER, "segments.ts"));
    expect(highlightingModules(modules)).toEqual([]);
  });

  test("comment commands: only comment create (and page update with threads) loads the parser", async () => {
    await loadedModules([
      MAIN,
      "page",
      "create",
      "Commented",
      "--body",
      "# Guide\n\nCheck the config.\n",
      "--project",
      fixture.name,
    ]);

    const created = await loadedModules([
      MAIN,
      "comment",
      "create",
      "Commented",
      "--quote",
      "Check the config.",
      "--body",
      "Clarify this.",
      "--project",
      fixture.name,
    ]);
    expect(created).toContain(join(REPO, "src/cli/comments.ts"));
    expect(parserModules(created)).toContain(join(PARSER, "segments.ts"));
    expect(parserModules(created)).toContain(join(PARSER, "anchors.ts"));
    expect(highlightingModules(created)).toEqual([]);

    const updatedWithThread = await loadedModules([
      MAIN,
      "page",
      "update",
      "Commented",
      "--body",
      "# Guide\n\nPlease check the config.\n",
      "--project",
      fixture.name,
    ]);
    expect(updatedWithThread).toContain(join(REPO, "src/cli/pages.ts"));
    expect(parserModules(updatedWithThread)).toContain(join(PARSER, "segments.ts"));
    expect(parserModules(updatedWithThread)).toContain(join(PARSER, "anchors.ts"));
    expect(highlightingModules(updatedWithThread)).toEqual([]);

    for (const line of [
      ["comment", "list"],
      ["comment", "list", "--page", "Commented"],
      ["comment", "show", "1"],
      ["comment", "reply", "1", "--body", "Done."],
      ["comment", "resolve", "1"],
      ["comment", "reopen", "1"],
      ["comment", "delete", "1"],
      ["ticket", "comment", "add", "1", "--body", "Looks good."],
      ["ticket", "comment", "list", "1"],
      ["ticket", "comment", "delete", "1"],
    ]) {
      const modules = await loadedModules([MAIN, ...line, "--project", fixture.name]);
      expect(modules).toContain(join(REPO, "src/cli/comments.ts"));
      expect(parserModules(modules)).toEqual([]);
      expect(highlightingModules(modules)).toEqual([]);
    }
  });
});

// Each command above also loads neither the Tree-sitter client nor web-tree-sitter.
describe("the Tree-sitter client and web-tree-sitter", () => {
  test("the recorder sees OpenTUI, which holds the client, in a process that loads the TUI's highlighter", async () => {
    const modules = await loadedModules([join(REPO, "src/tui/highlighting.ts")]);
    expect(modules).toContain(join(REPO, "src/tui/widgets/markdown/highlighter.ts"));
    expect(modules.some((path) => path.includes("/node_modules/@opentui/core/"))).toBe(true);
  });
});
