import { expect, test } from "bun:test";
import { join } from "node:path";

const MAIN = join(import.meta.dir, "../../src/main.ts");
const ENTRY_WITH_TEST_COMMANDS = join(import.meta.dir, "entry.ts");

async function spawn(script: string, argv: string[], stdin?: string) {
  const child = Bun.spawn([process.execPath, script, ...argv], {
    stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
    stdout: "pipe",
    stderr: "pipe",
    env: { ...process.env },
  });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  return { stdout, stderr, exitCode };
}

test("the entry point exits 2 for an unknown command, with the error on stderr", async () => {
  const result = await spawn(MAIN, ["nope", "--json"]);
  expect(result.exitCode).toBe(2);
  expect(result.stdout).toBe("");
  expect(JSON.parse(result.stderr).error).toMatchObject({ code: "usage" });
});

test("a body piped to stdin reaches the command byte for byte", async () => {
  const body = "Body\nline 2\n";
  const result = await spawn(
    ENTRY_WITH_TEST_COMMANDS,
    ["sample", "create", "--title", "First", "--description", "-", "--json"],
    body,
  );
  expect(result.exitCode).toBe(0);
  expect(JSON.parse(result.stdout).description).toBe(body);
});

test("help to a stdout that is not a terminal is plain text", async () => {
  const result = await spawn(MAIN, ["--help"]);
  expect(result.exitCode).toBe(0);
  expect(result.stdout).toStartWith("hacopa ");
  expect(result.stdout).toContain("Global flags:");
  expect(result.stdout).not.toContain("\x1b");
  expect(result.stderr).toBe("");
});
