import { afterAll, beforeAll, describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { buildTicketFixture, type TicketFixture } from "../fixtures/tickets.ts";
import { ok, run } from "./project-calls.ts";

const REPO = join(import.meta.dir, "../..");
const MAIN = join(REPO, "src/main.ts");
const RECORDER = join(import.meta.dir, "module-recorder.ts");
const PARSER = join(REPO, "src/core/markdown/");
const DIAGRAM = join(PARSER, "diagram/");
const SYNTAX = join(PARSER, "syntax/");
const DRAWING = join(REPO, "src/core/drawing/");
const HANDLERS = join(REPO, "src/cli/handlers/");

const home = mkdtempSync(join(tmpdir(), "hacopa-closure-"));
const lists = mkdtempSync(join(tmpdir(), "hacopa-closure-lists-"));
let fixture: TicketFixture;
let runs = 0;

// The setup runs in this process; only the calls under test are spawned and recorded.
beforeAll(async () => {
  fixture = await buildTicketFixture({ home, tickets: 20 });
  const place = { home, cwd: REPO };
  for (const argv of [
    ["milestone", "create", "Launch"],
    ["plan", "create", "Ship", "--filter", 'milestone = "Launch" or id in (1, 2)'],
    ["page-folder", "create", "guides"],
    ["page", "create", "Install", "--folder", "guides", "--body", "# Install"],
    ["page", "create", "Commented", "--body", "# Guide\n\nCheck the config.\n"],
    ["page-comment", "create", "Commented", "--quote", "Check the config.", "--body", "Why?"],
  ]) {
    ok(await run([...argv, "--project", fixture.name, "--json"], place));
  }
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

/** The command modules, each loaded only by the commands it runs. */
const handlerModules = (modules: string[]) => modules.filter((path) => path.startsWith(HANDLERS));

/** The parser itself: the diagram engine and the tokenizers in its folder have their own checks. */
const parserModules = (modules: string[]) =>
  modules.filter(
    (path) =>
      path.startsWith(PARSER) &&
      !path.startsWith(DIAGRAM) &&
      !path.startsWith(SYNTAX) &&
      !path.endsWith("/syntax.md"),
  );

/** The diagram engine, and the drawing code it shares with plans. */
const diagramModules = (modules: string[]) =>
  modules.filter((path) => path.startsWith(DIAGRAM) || path.startsWith(DRAWING)).sort();

/**
 * What `page check` may load of `diagramModules()`: the fence listing, and for a page with a
 * mermaid fence the parsers and the text measuring they use.
 */
const FENCES = [join(DIAGRAM, "fences.ts")];
const TEXT = join(DRAWING, "text.ts");
const PARSERS = [
  TEXT,
  ...[
    "c4.ts",
    "check.ts",
    "er.ts",
    "fences.ts",
    "flowchart.ts",
    "marks.ts",
    "mindmap.ts",
    "sequence.ts",
    "source.ts",
    "state.ts",
  ].map((name) => join(DIAGRAM, name)),
];

const UI_PACKAGE = /\/node_modules\/(@opentui|react)\//;
/** OpenTUI, React, and hacopa's syntax tokenizers must never load in the CLI. */
const highlightingModules = (modules: string[]) =>
  modules.filter((path) => path.startsWith(SYNTAX) || UI_PACKAGE.test(path));

describe("the CLI does not load the markdown parser", () => {
  test("the recorder sees the parser in a process that loads it", async () => {
    const modules = await loadedModules([join(REPO, "tests/core/markdown/hostile-one.ts"), "0"]);
    expect(parserModules(modules)).toContain(join(PARSER, "segments.ts"));
  });

  test("hacopa --version", async () => {
    const modules = await loadedModules([MAIN, "--version"]);
    expect(modules).toContain(MAIN);
    expect(handlerModules(modules)).toEqual([]);
    expect(parserModules(modules)).toEqual([]);
    expect(diagramModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });

  // One call per handler module, and every command of the two modules where one handler loads the
  // parser with import(). In order, each against the state the one before it left; this page
  // update runs on a page with no threads.
  test.each<[string, string[]]>([
    ["src/cli/handlers/tickets.ts", ["ticket", "show", "1"]],
    ["src/cli/handlers/statuses.ts", ["status", "list"]],
    ["src/cli/handlers/tags.ts", ["tag", "list"]],
    ["src/cli/handlers/milestones.ts", ["milestone", "show", "Launch"]],
    ["src/cli/handlers/plans.ts", ["plan", "list"]],
    ["src/cli/handlers/folders.ts", ["page-folder", "list"]],
    ["src/cli/handlers/pages.ts", ["page", "list"]],
    ["src/cli/handlers/pages.ts", ["page", "show", "guides/Install"]],
    ["src/cli/handlers/pages.ts", ["page", "create", "Spare", "--body", "# Spare"]],
    ["src/cli/handlers/pages.ts", ["page", "update", "1", "--body", "# Install twice"]],
    ["src/cli/handlers/pages.ts", ["page", "rename", "3", "Extra"]],
    ["src/cli/handlers/pages.ts", ["page", "move", "3", "--folder", "guides"]],
    ["src/cli/handlers/pages.ts", ["page", "delete", "3"]],
    ["src/cli/handlers/page-comments.ts", ["page-comment", "list"]],
    ["src/cli/handlers/page-comments.ts", ["page-comment", "show", "1"]],
    ["src/cli/handlers/page-comments.ts", ["page-comment", "reply", "1", "--body", "Done."]],
    ["src/cli/handlers/page-comments.ts", ["page-comment", "resolve", "1"]],
    ["src/cli/handlers/page-comments.ts", ["page-comment", "reopen", "1"]],
    ["src/cli/handlers/page-comments.ts", ["page-comment", "delete", "1"]],
    [
      "src/cli/handlers/ticket-comments.ts",
      ["ticket", "comment", "add", "1", "--body", "Looks good."],
    ],
    ["src/cli/handlers/ticket-comments.ts", ["ticket", "comment", "list", "1"]],
    ["src/cli/handlers/ticket-comments.ts", ["ticket", "comment", "delete", "1"]],
    ["src/cli/handlers/settings.ts", ["settings", "list"]],
    ["src/cli/handlers/open.ts", ["ticket", "open", "1"]],
    ["src/cli/handlers/syntax.ts", ["syntax"]],
  ])("%s: hacopa %p", async (handler, line) => {
    const modules = await loadedModules([MAIN, ...line, "--project", fixture.name]);
    expect(handlerModules(modules)).toEqual([join(REPO, handler)]);
    expect(parserModules(modules)).toEqual([]);
    // The text plan is laid out in cells.
    expect(diagramModules(modules)).toEqual(handler === "src/cli/handlers/plans.ts" ? [TEXT] : []);
    expect(highlightingModules(modules)).toEqual([]);
  });

  test("hacopa page check loads the parser and no highlighting", async () => {
    const modules = await loadedModules([MAIN, "page", "check", "--project", fixture.name]);
    expect(modules).toContain(join(REPO, "src/cli/handlers/page-check.ts"));
    expect(parserModules(modules)).toContain(join(PARSER, "segments.ts"));
    expect(diagramModules(modules)).toEqual(FENCES);
    expect(highlightingModules(modules)).toEqual([]);
  });

  test("hacopa page check loads the diagram parsers, and no layout, only for a mermaid fence", async () => {
    const check = (body: string) =>
      loadedModules([MAIN, "page", "check", "--body", body, "--project", fixture.name]);
    const fence = await check("```mermaid\nflowchart TD\n  A --> B\n```\n");
    expect(diagramModules(fence)).toEqual(PARSERS);
    expect(highlightingModules(fence)).toEqual([]);
    const prose = await check("A mermaid swims.\n\n```ts\nconst mermaid = 1;\n```\n");
    expect(diagramModules(prose)).toEqual(FENCES);
  });

  test("page export and ticket export load the exporter, and no diagrams or highlighting", async () => {
    const exportedPage = await loadedModules([
      MAIN,
      "page",
      "export",
      "guides/Install",
      "--project",
      fixture.name,
    ]);
    expect(exportedPage).toContain(join(REPO, "src/cli/handlers/export.ts"));
    expect(parserModules(exportedPage)).toContain(join(PARSER, "export/export.ts"));
    expect(diagramModules(exportedPage)).toEqual([]);
    expect(highlightingModules(exportedPage)).toEqual([]);

    const exportedTicket = await loadedModules([
      MAIN,
      "ticket",
      "export",
      "1",
      "--project",
      fixture.name,
    ]);
    expect(exportedTicket).toContain(join(REPO, "src/cli/handlers/export.ts"));
    expect(parserModules(exportedTicket)).toContain(join(PARSER, "export/export.ts"));
    expect(diagramModules(exportedTicket)).toEqual([]);
    expect(highlightingModules(exportedTicket)).toEqual([]);
  });

  test("page-comment create, and page update on a page with threads, load the parser", async () => {
    const created = await loadedModules([
      ...[MAIN, "page-comment", "create", "Commented", "--quote", "Check the config."],
      ...["--body", "Clarify this.", "--project", fixture.name],
    ]);
    expect(created).toContain(join(REPO, "src/cli/handlers/page-comments.ts"));
    expect(parserModules(created)).toContain(join(PARSER, "anchors.ts"));
    expect(diagramModules(created)).toEqual([]);
    expect(highlightingModules(created)).toEqual([]);

    const updated = await loadedModules([
      ...[MAIN, "page", "update", "2", "--body", "# Guide\n\nPlease check the config.\n"],
      ...["--project", fixture.name],
    ]);
    expect(updated).toContain(join(REPO, "src/cli/handlers/pages.ts"));
    expect(parserModules(updated)).toContain(join(PARSER, "anchors.ts"));
    expect(diagramModules(updated)).toEqual([]);
    expect(highlightingModules(updated)).toEqual([]);
  });
});

const SEARCH = [
  "src/cli/handlers/search.ts",
  "src/service/search.ts",
  "src/core/search.ts",
  "src/core/search-rows.ts",
  "src/store/sqlite/search.ts",
].map((path) => join(REPO, path));
const searchModules = (modules: string[]) => modules.filter((path) => SEARCH.includes(path));

describe("only hacopa search loads the search modules", () => {
  test.each<[string[]]>([
    [["--version"]],
    [["ticket", "list"]],
    [["ticket", "show", "1"]],
    [["page", "list"]],
    [["page", "show", "guides/Install", "--lines", "1"]],
  ])("hacopa %p", async (line) => {
    const modules = await loadedModules([MAIN, ...line, "--project", fixture.name]);
    expect(searchModules(modules)).toEqual([]);
  });

  test("hacopa search loads them, and no parser, diagrams or highlighting", async () => {
    const modules = await loadedModules([MAIN, "search", "install", "--project", fixture.name]);
    for (const path of SEARCH.filter((path) => !path.endsWith("search-rows.ts"))) {
      expect(modules).toContain(path);
    }
    expect(parserModules(modules)).toEqual([]);
    expect(diagramModules(modules)).toEqual([]);
    expect(highlightingModules(modules)).toEqual([]);
  });
});

describe("the TUI's syntax tokenizers", () => {
  test("the recorder sees the tokenizers in a process that loads the reader model", async () => {
    const modules = await loadedModules([join(REPO, "src/tui/widgets/markdown/reader-model.ts")]);
    expect(highlightingModules(modules)).toContain(join(SYNTAX, "tokenize.ts"));
  });
});
