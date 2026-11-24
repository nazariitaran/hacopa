// Runs an agent's session as a shell script, line by line, against the CLI from this checkout.

import { expect } from "bun:test";
import { chmodSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { workFolder } from "../workspace.ts";

const MAIN = join(import.meta.dir, "../../src/main.ts");

const jq = Bun.which("jq");
const bash = Bun.which("bash");

/** False, with a warning, when bash or jq is missing from PATH. */
export function canRunSessions(what: string): boolean {
  if (jq !== null && bash !== null) return true;
  console.warn(`${what} tests are skipped: they need bash and jq on PATH`);
  return false;
}

function isInside(path: string, folder: string): boolean {
  const rel = relative(folder, path);
  return rel !== "" && !rel.startsWith("..") && !rel.startsWith("/");
}

function canonical(path: string): string {
  try {
    return realpathSync(path);
  } catch {
    return resolve(path);
  }
}

const TEMP = canonical(tmpdir());
const REAL_HOME = canonical(homedir());

/**
 * Runs the session under bash with `hacopa` first on PATH and a temporary HOME; each line must end
 * with exit status 0. Its first line sets `HACOPA_HOME` and the working directory with `mktemp`.
 * Returns the data folder the session used, resolved, and deletes the folders it made.
 */
export async function runSession(session: string) {
  const bin = workFolder("bin");
  const hacopa = join(bin, "hacopa");
  writeFileSync(hacopa, `#!/bin/sh\nexec "${process.execPath}" "${MAIN}" "$@"\n`);
  chmodSync(hacopa, 0o755);
  const out = join(workFolder("out"), "folders");
  const [first = "", ...rest] = session.split("\n").map((line, n) => `${line} || fail ${n + 1}`);
  const script = [
    "set -o pipefail",
    'fail() { echo "session line $1 failed" >&2; exit 1; }',
    first,
    // An empty HACOPA_HOME counts as unset, which is the real data folder: nothing runs without one.
    `[ -n "$HACOPA_HOME" ] && [ -d "$HACOPA_HOME" ] || { echo "HACOPA_HOME is not a folder" >&2; exit 1; }`,
    `case "$HACOPA_HOME" in "" | "$REAL_HOME"/.hacopa | "$REAL_HOME"/.hacopa/* | "$HOME"/.hacopa | "$HOME"/.hacopa/*) echo "HACOPA_HOME is a real data folder" >&2; exit 1;; esac`,
    `printf '%s\\n%s' "$(cd "$HACOPA_HOME" && pwd -P)" "$(pwd -P)" > "${out}"`,
    ...rest,
  ].join("\n");
  const child = Bun.spawn([bash ?? "bash", "-c", script], {
    env: {
      PATH: `${bin}:${process.env.PATH ?? ""}`,
      HOME: workFolder("home"),
      TMPDIR: TEMP,
      REAL_HOME,
    },
    stdout: "pipe",
    stderr: "pipe",
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  const [home = "", cwd = ""] = existsSync(out) ? readFileSync(out, "utf8").split("\n") : [];
  for (const folder of [home, cwd]) {
    if (isInside(folder, TEMP)) rmSync(folder, { recursive: true, force: true });
  }
  return { stdout, stderr, exitCode, home };
}

export function expectTemporaryHome(home: string): void {
  expect(isInside(home, TEMP)).toBe(true);
  expect(isInside(home, REAL_HOME)).toBe(false);
}
