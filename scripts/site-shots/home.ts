// Bun reads HOME once, at start-up, so a script that wants a home folder of its own runs itself again
// with one.
import { mkdtempSync, rmSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";

const OWN = "HACOPA_SHOTS_HOME";
const REAL = "HACOPA_SHOTS_REAL_HOME";

function set(name: string): string | undefined {
  const value = process.env[name];
  return value === undefined || value === "" ? undefined : value;
}

/**
 * The temporary home folder this run has. Without one yet, runs the script again in a new one,
 * removes it and exits with the run's exit code.
 */
export async function ownHome(): Promise<string> {
  const own = set(OWN);
  if (own !== undefined) return own;
  const home = mkdtempSync(join(tmpdir(), "hacopa-shots-home-"));
  // ctrl+c reaches the run too; waiting it out lets the folder be removed.
  process.on("SIGINT", () => {});
  let code = 1;
  try {
    const run = Bun.spawn([process.execPath, Bun.main, ...process.argv.slice(2)], {
      env: { ...process.env, HOME: home, [OWN]: home, [REAL]: homedir() },
      stdio: ["inherit", "inherit", "inherit"],
    });
    code = (await run.exited) || (run.signalCode === null ? 0 : 1);
  } finally {
    rmSync(home, { recursive: true, force: true });
  }
  process.exit(code);
}

/** The user's own home folder, where their fonts are, whatever HOME says. */
export function realHome(): string {
  return set(REAL) ?? homedir();
}
