import { readFileSync, realpathSync, statSync } from "node:fs";
import { basename, dirname, resolve } from "node:path";

function readText(path: string): string | undefined {
  try {
    return readFileSync(path, "utf8");
  } catch {
    return undefined;
  }
}

function realFolder(path: string): string | undefined {
  try {
    const real = realpathSync(path);
    return statSync(real).isDirectory() ? real : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The main checkout of the linked git worktree whose root is `folder`, or undefined when `folder` is
 * not one. A worktree root holds a `.git` file naming its folder in the main checkout's `.git`, and
 * that folder's `commondir` names the main `.git`. No `git` process is started.
 */
export function mainCheckoutOf(folder: string): string | undefined {
  // Relative entries are relative to the real folders: `..` after a symlink leaves its target.
  const root = realFolder(folder);
  if (root === undefined) return undefined;
  const pointer = readText(resolve(root, ".git"));
  const gitdirLine = pointer?.match(/^gitdir: (.+?)\r?\n?$/)?.[1];
  if (gitdirLine === undefined) return undefined;
  const gitdir = realFolder(resolve(root, gitdirLine));
  if (gitdir === undefined) return undefined;
  const commondir = readText(resolve(gitdir, "commondir"))?.trim();
  if (commondir === undefined || commondir === "") return undefined;
  const common = realFolder(resolve(gitdir, commondir));
  // A bare repository's common folder has no checkout beside it.
  if (common === undefined || basename(common) !== ".git") return undefined;
  return realFolder(dirname(common));
}
