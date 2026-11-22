import { describe, expect, test } from "bun:test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import {
  freshHome,
  git,
  listTree,
  projectFolders,
  registryOf,
  repoWithWorktree,
  workFolder,
} from "../workspace.ts";

const MAIN = join(import.meta.dir, "../../src/main.ts");
const ENTRY_WITH_TEST_COMMANDS = join(import.meta.dir, "entry.ts");

function start(script: string, argv: string[], cwd: string, env: Record<string, string>) {
  return Bun.spawn([process.execPath, script, ...argv], {
    cwd,
    env,
    stdin: "ignore",
    stdout: "pipe",
    stderr: "pipe",
  });
}

async function finish(child: ReturnType<typeof start>) {
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

function hacopa(argv: string[], cwd: string, env: Record<string, string>) {
  return finish(start(ENTRY_WITH_TEST_COMMANDS, argv, cwd, env));
}

describe("8 processes running hacopa init in one folder at once", () => {
  for (const round of [1, 2, 3, 4, 5]) {
    test(`round ${round}: one creates the project and seven fail with project-exists`, async () => {
      const home = freshHome();
      const folder = workFolder();
      const env = { ...process.env, HACOPA_HOME: home } as Record<string, string>;
      const children = Array.from({ length: 8 }, () =>
        start(MAIN, ["init", "--json"], folder, env),
      );
      const results = await Promise.all(children.map(finish));
      const codes = results.map((r) => r.exitCode).sort();
      expect(codes).toEqual([0, 1, 1, 1, 1, 1, 1, 1]);
      for (const failed of results.filter((r) => r.exitCode === 1)) {
        expect(failed.stdout).toBe("");
        expect(JSON.parse(failed.stderr).error.code).toBe("project-exists");
      }
      const created = JSON.parse(results.find((r) => r.exitCode === 0)?.stdout ?? "");
      expect(registryOf(home).projects.map((p) => p.id)).toEqual([created.id]);
      expect(projectFolders(home)).toEqual([created.id]);
    }, 30_000);
  }
});

describe("the working directory", () => {
  test("holds no new file after init and a few commands, and git status prints nothing", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    const env = { ...process.env, HACOPA_HOME: home } as Record<string, string>;
    const before = { main: listTree(main), wt: listTree(wt) };
    const calls: [argv: string[], cwd: string, exitCode: number, code?: string][] = [
      [["init"], main, 0],
      [["where"], main, 0],
      [["where"], wt, 0],
      [["project", "list"], main, 0],
      [["init"], main, 1, "project-exists"],
      [["logs"], wt, 0],
    ];
    for (const [argv, cwd, exitCode, code] of calls) {
      const result = await hacopa([...argv, "--json"], cwd, env);
      expect([argv, result.exitCode]).toEqual([argv, exitCode]);
      if (code !== undefined) expect(JSON.parse(result.stderr).error.code).toBe(code);
    }
    expect(listTree(main)).toEqual(before.main);
    expect(listTree(wt)).toEqual(before.wt);
    expect(git(main, "status", "--porcelain", "--ignored")).toBe("");
    expect(git(wt, "status", "--porcelain", "--ignored")).toBe("");
  }, 30_000);
});

describe("an empty PATH", () => {
  test("init and lookup work, in a folder and in a linked worktree's root", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    const sub = join(wt, "sub");
    mkdirSync(sub);
    const env = { HACOPA_HOME: home, PATH: "" };
    const created = await hacopa(["init", "--json"], main, env);
    expect(created.exitCode).toBe(0);
    const { id } = JSON.parse(created.stdout);
    for (const cwd of [main, wt]) {
      const found = await hacopa(["where", "--json"], cwd, env);
      expect(found.exitCode).toBe(0);
      expect(JSON.parse(found.stdout).id).toBe(id);
    }
    const none = await hacopa(["where", "--json"], sub, env);
    expect(none.exitCode).toBe(1);
    expect(JSON.parse(none.stderr).error.code).toBe("no-project");
  }, 30_000);
});
