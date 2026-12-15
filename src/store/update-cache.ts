import { mkdirSync, readFileSync } from "node:fs";
import { dirname } from "node:path";
import { type UpdateCache, updateCacheOf } from "../core/update-check.ts";
import { writeFileAtomically } from "./atomic-file.ts";
import { updateCheckPath } from "./paths.ts";

type Env = Readonly<Record<string, string | undefined>>;

/** The cache, or undefined when it is missing or does not read: either way the TUI checks again. */
export function readUpdateCache(env: Env): UpdateCache | undefined {
  try {
    return updateCacheOf(JSON.parse(readFileSync(updateCheckPath(env), "utf8")));
  } catch {
    return undefined;
  }
}

export function writeUpdateCache(env: Env, cache: UpdateCache): void {
  const path = updateCheckPath(env);
  mkdirSync(dirname(path), { recursive: true });
  writeFileAtomically(path, `${JSON.stringify(cache, null, 2)}\n`);
}
