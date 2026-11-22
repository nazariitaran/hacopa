import { describe, expect, test } from "bun:test";
import { chmodSync, existsSync, readFileSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative, resolve } from "node:path";
import { workFolder } from "../workspace.ts";

const MAIN = join(import.meta.dir, "../../src/main.ts");

// Each session runs as written, line by line, under bash; each line must end with exit status 0.
const SESSION = String.raw`export HACOPA_HOME=$(mktemp -d); cd $(mktemp -d)
hacopa init --name demo
printf 'Body\nline 2' | hacopa ticket create --title "First" --description - --tag cli --json
hacopa ticket show 1 --json | jq -e '.description == "Body\nline 2" and .tags == ["cli"]'
hacopa ticket list --tag cli --json | jq -e 'length == 1'
hacopa ticket update 1 --assignee ada --json | jq -e '.assignee == "ada"'
etag=$(hacopa ticket show 1 --json | jq -r .etag)
hacopa ticket update 1 --title "Second" --if-etag "$etag" --json | jq -e --arg e "$etag" '.etag != $e'
hacopa ticket update 1 --title "Third" --if-etag "$etag" --json 2>err.json; test $? -eq 1
jq -e '.error.code == "conflict"' err.json
hacopa ticket show 99 --json 2>err.json; test $? -eq 1
jq -e '.error.code == "not-found"' err.json
hacopa ticket delete 1 --json`;

const NO_BODY = `export HACOPA_HOME=$(mktemp -d); cd $(mktemp -d)
hacopa init --name demo
hacopa ticket create --title "No body" --json | jq -e '.description == null'`;

const jq = Bun.which("jq");
const bash = Bun.which("bash");
if (jq === null || bash === null) {
  console.warn("the ticket session tests are skipped: they need bash and jq on PATH");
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
 * Runs the session under bash with `hacopa` first on PATH and a temporary HOME. Returns the data
 * folder the session used, resolved, and deletes the folders it made with `mktemp`.
 */
async function runSession(session: string) {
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

function expectTemporaryHome(home: string): void {
  expect(isInside(home, TEMP)).toBe(true);
  expect(isInside(home, REAL_HOME)).toBe(false);
}

describe.skipIf(jq === null || bash === null)("the ticket session, as a shell script", () => {
  test("create, show, list, update with and without --if-etag, show a missing ticket, delete", async () => {
    const result = await runSession(SESSION);
    expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expectTemporaryHome(result.home);
    const deleted = JSON.parse(result.stdout.trim().split("\n").at(-1) ?? "");
    expect(deleted).toMatchObject({ deleted: { id: 1, title: "Second" }, changedTicketIds: [] });
  });

  test("a ticket created without a description shows null", async () => {
    const result = await runSession(NO_BODY);
    expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({
      exitCode: 0,
      stderr: "",
    });
    expectTemporaryHome(result.home);
  });
});
