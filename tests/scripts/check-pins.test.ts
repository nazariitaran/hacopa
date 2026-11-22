import { describe, expect, test } from "bun:test";
import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { BUN_VERSION, findPinProblems } from "../../scripts/check-pins.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/check-pins.ts");

const GOOD_PACKAGE = {
  name: "fixture",
  packageManager: `bun@${BUN_VERSION}`,
  dependencies: { react: "19.3.1" },
  devDependencies: { typescript: "7.0.2" },
  trustedDependencies: [],
};

function fixtureFolder(pkg: object, installed: string[] = []): string {
  const folder = mkdtempSync(join(process.env.HACOPA_HOME ?? "", "check-pins-"));
  writeFileSync(join(folder, "package.json"), JSON.stringify(pkg));
  for (const name of installed) {
    const dir = join(folder, "node_modules", name);
    mkdirSync(dir, { recursive: true });
    writeFileSync(join(dir, "package.json"), JSON.stringify({ name, version: "1.0.0" }));
  }
  return folder;
}

function runCheckPins(folder: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, folder], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return { exitCode: result.exitCode, stderr: result.stderr.toString() };
}

describe("check-pins", () => {
  test("passes a package with exact versions", () => {
    expect(runCheckPins(fixtureFolder(GOOD_PACKAGE))).toEqual({ exitCode: 0, stderr: "" });
  });

  test("fails on a caret range", () => {
    const pkg = { ...GOOD_PACKAGE, dependencies: { react: "^1.2.3" } };
    const result = runCheckPins(fixtureFolder(pkg));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('dependencies.react is "^1.2.3"');
  });

  test("fails on latest", () => {
    const pkg = { ...GOOD_PACKAGE, devDependencies: { typescript: "latest" } };
    const result = runCheckPins(fixtureFolder(pkg));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('devDependencies.typescript is "latest"');
  });

  test("fails on a trusted dependency", () => {
    const pkg = { ...GOOD_PACKAGE, trustedDependencies: ["esbuild"] };
    const result = runCheckPins(fixtureFolder(pkg));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("trustedDependencies must be empty");
  });

  test("fails when ws or react-devtools-core is installed", () => {
    const result = runCheckPins(fixtureFolder(GOOD_PACKAGE, ["ws", "react-devtools-core"]));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("ws is installed");
    expect(result.stderr).toContain("react-devtools-core is installed");
  });

  test("fails on a nested ws", () => {
    const result = runCheckPins(fixtureFolder(GOOD_PACKAGE, ["other/node_modules/ws"]));
    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("ws is installed");
  });

  test.each([
    "~1.2.3",
    ">=1.2.3",
    "1.2.x",
    "1.2",
    "*",
    "next",
    "workspace:*",
    "npm:react@19.3.1",
    "github:owner/repo",
    "file:../x",
  ])("refuses %p", (version) => {
    const problems = findPinProblems({
      pkg: { ...GOOD_PACKAGE, dependencies: { x: version } },
      bunVersion: BUN_VERSION,
      installed: [],
    });
    expect(problems).toHaveLength(1);
  });

  test("accepts a prerelease version", () => {
    const problems = findPinProblems({
      pkg: { ...GOOD_PACKAGE, dependencies: { x: "1.0.0-rc.1" } },
      bunVersion: BUN_VERSION,
      installed: [],
    });
    expect(problems).toEqual([]);
  });

  test("fails on another Bun version", () => {
    const problems = findPinProblems({ pkg: GOOD_PACKAGE, bunVersion: "1.4.5", installed: [] });
    expect(problems).toEqual([`Bun is 1.4.5, not ${BUN_VERSION}`]);
  });

  test("fails on another packageManager", () => {
    const problems = findPinProblems({
      pkg: { ...GOOD_PACKAGE, packageManager: "bun@1.4.5" },
      bunVersion: BUN_VERSION,
      installed: [],
    });
    expect(problems).toHaveLength(1);
  });
});
