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

const realHome = canonical(homedir());
const home = mkdtempSync(join(realpathSync(tmpdir()), "hacopa-test-"));
// The coding agents' folders hacopa installs its skill in are under HOME, so a test never reaches
// the real ones.
const userHome = mkdtempSync(join(realpathSync(tmpdir()), "hacopa-test-home-"));
afterAll(() => {
  rmSync(home, { recursive: true, force: true });
  rmSync(userHome, { recursive: true, force: true });
});
process.env.HACOPA_HOME = home;
process.env.HOME = userHome;
// Only a compiled binary checks for updates; this keeps a test that builds one off the network.
process.env.HACOPA_NO_UPDATE_CHECK = "1";
// Tests read what child processes print as plain text; a terminal that forces colour would
// colour it.
delete process.env.FORCE_COLOR;
delete process.env.CLICOLOR_FORCE;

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

const dataFolder = canonical(process.env.HACOPA_HOME ?? join(realHome, ".hacopa"));
const realDataFolder = canonical(join(realHome, ".hacopa"));
if (isInside(dataFolder, realDataFolder)) {
  throw new Error(`refusing to run tests: the data folder ${dataFolder} is the real one`);
}
if (canonical(process.env.HOME ?? realHome) === realHome) {
  throw new Error("refusing to run tests: HOME is the real home folder");
}

console.error(`HACOPA_HOME=${dataFolder}`);
