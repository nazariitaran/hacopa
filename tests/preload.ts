import { afterAll, afterEach } from "bun:test";
import { mkdtempSync, realpathSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import {
  guardClipboardPrograms,
  guardNativeClipboard,
  takeSystemClipboardCalls,
} from "./system-clipboard.ts";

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

// A child spawned without `env` gets the environment the run started with, which lacks the
// HACOPA_HOME set above, so it would use the real data folder.
type SpawnArgs = [command: unknown, options?: { env?: Record<string, string | undefined> }];
function withTestEnv(args: SpawnArgs): SpawnArgs {
  const [command, options] = args;
  if (Array.isArray(command)) {
    return [command, { ...options, env: options?.env ?? { ...process.env } }];
  }
  const spec = command as { env?: Record<string, string | undefined> };
  return [{ ...spec, env: spec.env ?? { ...process.env } }];
}
const spawn = Bun.spawn as unknown as (...args: SpawnArgs) => unknown;
const spawnSync = Bun.spawnSync as unknown as (...args: SpawnArgs) => unknown;
Object.assign(Bun, {
  spawn: (...args: SpawnArgs) => spawn(...withTestEnv(args)),
  spawnSync: (...args: SpawnArgs) => spawnSync(...withTestEnv(args)),
});

// A test never reaches the system clipboard: the refusal throws where it is asked, and a refusal
// that something caught still fails the test here.
guardClipboardPrograms();
guardNativeClipboard();
afterEach(() => {
  const calls = takeSystemClipboardCalls();
  if (calls.length > 0) {
    throw new Error(`the test asked for the system clipboard: ${calls.join(", ")}`);
  }
});

const dataFolder = canonical(process.env.HACOPA_HOME ?? join(homedir(), ".hacopa"));
const realDataFolder = canonical(join(homedir(), ".hacopa"));
if (isInside(dataFolder, realDataFolder)) {
  throw new Error(`refusing to run tests: the data folder ${dataFolder} is the real one`);
}

console.error(`HACOPA_HOME=${dataFolder}`);
