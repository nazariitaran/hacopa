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

/** OpenTUI, whose Tree-sitter client is in its core, web-tree-sitter, and hacopa's highlighter. */
const HIGHLIGHTING =
  /\/node_modules\/(@opentui|web-tree-sitter)\/|\/src\/tui\/(highlighting\.ts|widgets\/markdown\/highlighter)/;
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
});

// Each command above also loads neither the Tree-sitter client nor web-tree-sitter.
describe("the Tree-sitter client and web-tree-sitter", () => {
  test("the recorder sees OpenTUI, which holds the client, in a process that loads the TUI's highlighter", async () => {
    const modules = await loadedModules([join(REPO, "src/tui/highlighting.ts")]);
    expect(modules).toContain(join(REPO, "src/tui/widgets/markdown/highlighter.ts"));
    expect(modules.some((path) => path.includes("/node_modules/@opentui/core/"))).toBe(true);
  });
});
