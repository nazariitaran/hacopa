import { describe, expect, test } from "bun:test";
import { join } from "node:path";

const SCRIPT = join(import.meta.dir, "../../scripts/smoke-binary.ts");

function runScript(args: string[]) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

describe("smoke-binary", () => {
  test("it takes exactly one binary", () => {
    for (const args of [[], ["a", "b"], ["--help"]]) {
      const run = runScript(args);
      expect(run.exitCode).toBe(2);
      expect(run.stderr).toBe("usage: bun scripts/smoke-binary.ts <binary>\n");
    }
  });

  test("a program that is not hacopa fails the first step, which it names", () => {
    const run = runScript(["/usr/bin/false"]);
    expect(run.exitCode).toBe(1);
    expect(run.stdout).toBe("");
    expect(run.stderr).toStartWith(
      "smoke-binary: --version prints the package.json version: expected ",
    );
  });
});
