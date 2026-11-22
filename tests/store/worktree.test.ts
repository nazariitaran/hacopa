import { describe, expect, test } from "bun:test";
import { mkdirSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from "node:fs";
import { join, relative } from "node:path";
import { mainCheckoutOf } from "../../src/store/worktree.ts";
import { git, repoWithWorktree, workFolder } from "../workspace.ts";

describe("mainCheckoutOf", () => {
  test("finds the main checkout from a linked worktree's root", () => {
    const { main, wt } = repoWithWorktree();
    expect(mainCheckoutOf(wt)).toBe(main);
  });

  test("follows a relative gitdir and a relative commondir", () => {
    const { main, wt } = repoWithWorktree();
    const gitdir = readFileSync(join(wt, ".git"), "utf8")
      .replace(/^gitdir: /, "")
      .trim();
    writeFileSync(join(wt, ".git"), `gitdir: ${relative(wt, gitdir)}\n`);
    expect(readFileSync(join(gitdir, "commondir"), "utf8").trim()).toBe("../..");
    expect(mainCheckoutOf(wt)).toBe(main);
  });

  test("follows a worktree added with --relative-paths, reached through a symlink", () => {
    const { main, wt } = repoWithWorktree("--relative-paths");
    expect(readFileSync(join(wt, ".git"), "utf8")).toStartWith("gitdir: ../main/.git/worktrees/");
    const alias = join(workFolder(), "alias");
    symlinkSync(wt, alias);
    expect(mainCheckoutOf(alias)).toBe(main);
    expect(mainCheckoutOf(wt)).toBe(main);
  });

  test("is undefined for the main checkout, a subfolder, a plain folder and a bare repository's worktree", () => {
    const { main, wt } = repoWithWorktree();
    const sub = join(wt, "sub");
    mkdirSync(sub);
    expect(mainCheckoutOf(main)).toBeUndefined();
    expect(mainCheckoutOf(sub)).toBeUndefined();
    expect(mainCheckoutOf(realpathSync(workFolder()))).toBeUndefined();
    const bare = workFolder("bare.git");
    git(bare, "init", "--quiet", "--bare", "--initial-branch=main");
    const seed = workFolder("seed");
    git(seed, "init", "--quiet", "--initial-branch=main");
    git(seed, "commit", "--quiet", "--allow-empty", "--message", "first");
    git(seed, "push", "--quiet", bare, "main");
    git(bare, "worktree", "add", "--quiet", "../linked", "main");
    expect(mainCheckoutOf(realpathSync(join(bare, "../linked")))).toBeUndefined();
  });

  test("treats a missing or garbled .git file or commondir as no worktree", () => {
    const { wt } = repoWithWorktree();
    const gitdir = readFileSync(join(wt, ".git"), "utf8")
      .replace(/^gitdir: /, "")
      .trim();
    const cases: [file: string, text: string][] = [
      [join(wt, ".git"), "not a pointer\n"],
      [join(wt, ".git"), "gitdir: \n"],
      [join(wt, ".git"), "gitdir: /no/such/folder\n"],
      [join(gitdir, "commondir"), ""],
      [join(gitdir, "commondir"), "/no/such/folder\n"],
      [join(gitdir, "commondir"), "\0\0\0"],
    ];
    for (const [file, text] of cases) {
      const before = readFileSync(file, "utf8");
      writeFileSync(file, text);
      expect(mainCheckoutOf(wt)).toBeUndefined();
      writeFileSync(file, before);
    }
    const submodule = workFolder("sub");
    const modules = workFolder("modules");
    writeFileSync(join(submodule, ".git"), `gitdir: ${modules}\n`);
    expect(mainCheckoutOf(submodule)).toBeUndefined();
  });
});
