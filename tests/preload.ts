import { afterAll } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

function isInside(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel === "" || (!rel.startsWith("..") && !rel.startsWith("/"));
}

const home = mkdtempSync(join(realpathSync(tmpdir()), "hacopa-test-"));
afterAll(() => rmSync(home, { recursive: true, force: true }));
process.env.HACOPA_HOME = home;

const dataFolder = canonical(process.env.HACOPA_HOME ?? join(homedir(), ".hacopa"));
const realDataFolder = canonical(join(homedir(), ".hacopa"));
if (isInside(dataFolder, realDataFolder)) {
  throw new Error(`refusing to run tests: the data folder ${dataFolder} is the real one`);
}

console.error(`HACOPA_HOME=${dataFolder}`);
