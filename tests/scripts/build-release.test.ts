import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  BUILD_FLAGS,
  bundlesProductionReact,
  sha256sums,
  TARGETS,
} from "../../scripts/build-release.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/build-release.ts");

function runScript(args: string[]) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, ...args], {
    stdout: "pipe",
    stderr: "pipe",
  });
  return { exitCode: result.exitCode, stderr: result.stderr.toString() };
}

describe("build-release", () => {
  test("SHA256SUMS reads as shasum -a 256 writes it", () => {
    const text = sha256sums([
      { name: "a.tar.gz", bytes: new TextEncoder().encode("abc") },
      { name: "b.tar.gz", bytes: new Uint8Array() },
    ]);
    expect(text).toBe(
      "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad  a.tar.gz\n" +
        "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855  b.tar.gz\n",
    );
  });

  test("a binary passes only with React's production build in it and its development build out", () => {
    const bytes = (text: string) => new TextEncoder().encode(`\0${text}\0`);
    expect(bundlesProductionReact(bytes("Minified React error #31"))).toBe(true);
    expect(bundlesProductionReact(bytes("Each child in a list should have a unique key"))).toBe(
      false,
    );
    expect(
      bundlesProductionReact(
        bytes("Minified React error, Each child in a list should have a unique"),
      ),
    ).toBe(false);
    expect(bundlesProductionReact(bytes("no React at all"))).toBe(false);
    for (const development of [
      "Can't call %s on a component that is not yet mounted",
      'A props object containing a "key" prop is being spread into JSX',
    ]) {
      expect(bundlesProductionReact(bytes(`Minified React error ${development}`))).toBe(false);
    }
  });

  test("it builds macOS and Linux for arm64 and x64, and leaves the musl libraries out", () => {
    expect(TARGETS.map(({ target, name }) => [target, name])).toEqual([
      ["bun-darwin-arm64", "hacopa-darwin-arm64"],
      ["bun-darwin-x64", "hacopa-darwin-x64"],
      ["bun-linux-arm64", "hacopa-linux-arm64"],
      ["bun-linux-x64", "hacopa-linux-x64"],
    ]);
    const externals = BUILD_FLAGS.flatMap((flag, at) =>
      flag === "--external" ? [BUILD_FLAGS[at + 1]] : [],
    );
    expect(externals).toContain("@opentui/core-linux-arm64-musl");
    expect(externals).toContain("@opentui/core-linux-x64-musl");
  });

  test("it takes exactly one out folder", () => {
    for (const args of [[], ["a", "b"], ["--help"]]) {
      const run = runScript(args);
      expect(run.exitCode).toBe(2);
      expect(run.stderr).toStartWith("usage: bun scripts/build-release.ts <out-folder>");
    }
  });

  test("it refuses an out folder that holds anything, or a file, before it builds", () => {
    const folder = mkdtempSync(join(process.env.HACOPA_HOME ?? "", "build-release-"));
    writeFileSync(join(folder, "old.tar.gz"), "");
    for (const out of [folder, join(folder, "old.tar.gz")]) {
      const run = runScript([out]);
      expect(run.exitCode).toBe(1);
      expect(run.stderr).toBe(`build-release: ${out} is not an empty folder\n`);
    }
  });
});
