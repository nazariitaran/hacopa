import { expect, test } from "bun:test";
import { existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import pkg from "../package.json" with { type: "json" };

test("tests run against a data folder under the system's temporary folder", () => {
  const home = process.env.HACOPA_HOME ?? "";
  expect(home.startsWith(`${realpathSync(tmpdir())}/`)).toBe(true);
  expect(existsSync(home)).toBe(true);
});

test("main prints the package version", () => {
  const result = Bun.spawnSync([
    process.execPath,
    join(import.meta.dir, "../src/main.ts"),
    "--version",
  ]);
  expect(result.exitCode).toBe(0);
  expect(result.stdout.toString()).toBe(`${pkg.version}\n`);
});
