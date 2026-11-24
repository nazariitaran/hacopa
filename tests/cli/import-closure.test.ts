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

const parserModules = (modules: string[]) => modules.filter((path) => path.startsWith(PARSER));

describe("the CLI does not load the markdown parser", () => {
  test("the recorder sees the parser in a process that loads it", async () => {
    const modules = await loadedModules([join(REPO, "tests/core/markdown/hostile-one.ts"), "0"]);
    expect(parserModules(modules)).toContain(join(PARSER, "segments.ts"));
  });

  test("hacopa --version", async () => {
    const modules = await loadedModules([MAIN, "--version"]);
    expect(modules).toContain(MAIN);
    expect(parserModules(modules)).toEqual([]);
  });

  test("hacopa ticket list", async () => {
    const modules = await loadedModules([MAIN, "ticket", "list", "--project", fixture.name]);
    expect(modules).toContain(join(REPO, "src/cli/commands.ts"));
    expect(parserModules(modules)).toEqual([]);
  });
});
