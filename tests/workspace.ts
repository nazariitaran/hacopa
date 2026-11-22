import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { type Registry, readRegistry } from "../src/store/registry.ts";

let work: string | undefined;

// Test files share this module, so the folder lives as long as the test process.
function workRoot(): string {
  if (work === undefined) {
    const root = mkdtempSync(join(tmpdir(), "hacopa-work-"));
    process.on("exit", () => rmSync(root, { recursive: true, force: true }));
    work = root;
  }
  return work;
}

/** A data folder of the test's own, inside the preload's. */
export function freshHome(): string {
  const home = process.env.HACOPA_HOME;
  if (home === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
  return mkdtempSync(join(home, "home-"));
}

/** A new empty folder for one test, outside the data folder. Parts name a folder inside it. */
export function workFolder(...parts: string[]): string {
  const folder = join(mkdtempSync(join(workRoot(), "case-")), ...parts);
  mkdirSync(folder, { recursive: true });
  return folder;
}

export function registryOf(home: string): Registry {
  return readRegistry({ env: { HACOPA_HOME: home } });
}

export function projectFolders(home: string): string[] {
  try {
    return readdirSync(join(home, "projects"));
  } catch {
    return [];
  }
}

/** Every path under the folder, `.git` left out. */
export function listTree(folder: string): string[] {
  return readdirSync(folder, { recursive: true, encoding: "utf8" })
    .filter((path) => path !== ".git" && !path.startsWith(".git/"))
    .sort();
}

const GIT_ENV = {
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "test",
  GIT_AUTHOR_EMAIL: "test@example.com",
  GIT_COMMITTER_NAME: "test",
  GIT_COMMITTER_EMAIL: "test@example.com",
};

export function git(cwd: string, ...args: string[]): string {
  const result = Bun.spawnSync(["git", ...args], {
    cwd,
    env: { ...process.env, ...GIT_ENV },
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    throw new Error(`git ${args.join(" ")} failed: ${result.stderr.toString()}`);
  }
  return result.stdout.toString();
}

/** A git repository at `<case>/main` with one commit, and its linked worktree at `<case>/wt`, added with `addFlags`. */
export function repoWithWorktree(...addFlags: string[]): { main: string; wt: string } {
  const main = workFolder("main");
  git(main, "init", "--quiet", "--initial-branch=main");
  git(main, "commit", "--quiet", "--allow-empty", "--message", "first");
  git(main, "worktree", "add", "--quiet", ...addFlags, "../wt");
  return { main: realpathSync(main), wt: realpathSync(join(main, "../wt")) };
}
