import { describe, expect, test } from "bun:test";
import { mkdtempSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { archiveSums, FormulaError, renderFormula } from "../../scripts/render-formula.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/render-formula.ts");
const ARM = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
const INTEL = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
const LINUX_ARM = "cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc";
const LINUX_INTEL = "dddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddddd";
const LINUX_SUMS = `${LINUX_ARM}  hacopa-linux-arm64.tar.gz\n${LINUX_INTEL}  hacopa-linux-x64.tar.gz\n`;
const SUMS = `${ARM}  hacopa-darwin-arm64.tar.gz\n${INTEL}  hacopa-darwin-x64.tar.gz\n${LINUX_SUMS}`;
const ALL = { macArm: ARM, macIntel: INTEL, linuxArm: LINUX_ARM, linuxIntel: LINUX_INTEL };

function sumsFile(text: string): string {
  const folder = mkdtempSync(join(process.env.HACOPA_HOME ?? "", "render-formula-"));
  writeFileSync(join(folder, "SHA256SUMS"), text);
  return join(folder, "SHA256SUMS");
}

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

describe("render-formula", () => {
  test("renders the tap's formula for a release", () => {
    const run = runScript(["1.2.3", sumsFile(SUMS)]);
    expect(run).toMatchObject({ exitCode: 0, stderr: "" });
    expect(run.stdout).toBe(`class Hacopa < Formula
  desc "Terminal project tracker for people and their coding agents"
  homepage "https://github.com/nazariitaran/hacopa"
  license "MIT"

  on_macos do
    depends_on macos: :ventura

    on_arm do
      url "https://github.com/nazariitaran/hacopa/releases/download/v1.2.3/hacopa-darwin-arm64.tar.gz"
      sha256 "${ARM}"
    end
    on_intel do
      url "https://github.com/nazariitaran/hacopa/releases/download/v1.2.3/hacopa-darwin-x64.tar.gz"
      sha256 "${INTEL}"
    end
  end

  on_linux do
    on_arm do
      url "https://github.com/nazariitaran/hacopa/releases/download/v1.2.3/hacopa-linux-arm64.tar.gz"
      sha256 "${LINUX_ARM}"
    end
    on_intel do
      url "https://github.com/nazariitaran/hacopa/releases/download/v1.2.3/hacopa-linux-x64.tar.gz"
      sha256 "${LINUX_INTEL}"
    end
  end

  def install
    bin.install "hacopa"
  end

  def caveats
    <<~EOS
      hacopa keeps its data in ~/.hacopa, or in the folder HACOPA_HOME names.
      brew uninstall hacopa leaves that folder in place.

      To let your coding agents use hacopa, answer the question the TUI asks
      the first time it opens, or run:
        hacopa skill install
      Before brew uninstall hacopa, hacopa skill remove takes it out again.

      Every release file is attested by hacopa's release workflow. To check one:
        gh attestation verify <file> --repo nazariitaran/hacopa
    EOS
  end

  test do
    ENV["HACOPA_HOME"] = (testpath/"data").to_s
    assert_equal version.to_s, shell_output("#{bin}/hacopa --version").strip
    system bin/"hacopa", "init", "--name", "brew-test"
    system bin/"hacopa", "ticket", "create", "--title", "Brew test ticket"
    assert_match "Brew test ticket", shell_output("#{bin}/hacopa ticket list --json")
  end
end
`);
  });

  test("a base URL replaces the release's folder, and the formula then names its version", () => {
    const run = runScript(["1.2.3", sumsFile(SUMS), "--base-url", "file:///tmp/build"]);
    expect(run).toMatchObject({ exitCode: 0, stderr: "" });
    expect(run.stdout).toContain(
      '  homepage "https://github.com/nazariitaran/hacopa"\n  version "1.2.3"\n',
    );
    expect(run.stdout).toContain('url "file:///tmp/build/hacopa-darwin-arm64.tar.gz"');
    expect(run.stdout).toContain('url "file:///tmp/build/hacopa-darwin-x64.tar.gz"');
    expect(run.stdout).toContain('url "file:///tmp/build/hacopa-linux-arm64.tar.gz"');
    expect(run.stdout).toContain('url "file:///tmp/build/hacopa-linux-x64.tar.gz"');
    const sums = archiveSums(SUMS);
    for (const baseUrl of [
      "file:///tmp/build/",
      "file:///tmp/1.2.3",
      "http://127.0.0.1:8080/out",
    ]) {
      const formula = renderFormula({ version: "1.2.3", sums, baseUrl });
      expect(formula).toContain('  version "1.2.3"\n');
      expect(formula).toContain(`url "${baseUrl.replace(/\/$/, "")}/hacopa-darwin-arm64.tar.gz"`);
    }
    expect(renderFormula({ version: "1.2.3", sums, baseUrl: "file:///" })).toContain(
      'url "file:///hacopa-darwin-arm64.tar.gz"',
    );
    for (const baseUrl of [
      "not a url",
      "ftp://host/x",
      "https://host/x?y=1",
      "file:///tmp/x#{1}",
    ]) {
      expect(() => renderFormula({ version: "1.2.3", sums, baseUrl })).toThrow(FormulaError);
    }
  });

  test("SHA256SUMS takes shasum's binary marker and other files, and refuses a missing archive or a bad line", () => {
    expect(
      archiveSums(
        `${ARM} *hacopa-darwin-arm64.tar.gz\n${INTEL}  hacopa-darwin-x64.tar.gz\n${LINUX_SUMS}${ARM}  other\n`,
      ),
    ).toEqual(ALL);
    expect(() => archiveSums(`${ARM}  hacopa-darwin-arm64.tar.gz\n${LINUX_SUMS}`)).toThrow(
      new FormulaError("SHA256SUMS has no line for hacopa-darwin-x64.tar.gz"),
    );
    expect(() =>
      archiveSums(`${ARM}  hacopa-darwin-arm64.tar.gz\n${INTEL}  hacopa-darwin-x64.tar.gz\n`),
    ).toThrow(new FormulaError("SHA256SUMS has no line for hacopa-linux-arm64.tar.gz"));
    expect(() => archiveSums(SUMS.replace(/^.*linux-x64.*\n/m, ""))).toThrow(
      new FormulaError("SHA256SUMS has no line for hacopa-linux-x64.tar.gz"),
    );
    expect(() => archiveSums(`${SUMS}not a sum\n`)).toThrow(FormulaError);
    expect(() => archiveSums(`${INTEL}  hacopa-darwin-x64.tar.gz\n${LINUX_SUMS}`)).toThrow(
      new FormulaError("SHA256SUMS has no line for hacopa-darwin-arm64.tar.gz"),
    );
    expect(() => archiveSums(`${SUMS}${ARM}  hacopa-darwin-x64.tar.gz\n`)).toThrow(
      new FormulaError("SHA256SUMS lists hacopa-darwin-x64.tar.gz twice"),
    );
    expect(archiveSums(SUMS.replaceAll("\n", "\r\n"))).toEqual(ALL);
  });

  test("it refuses a SHA256SUMS missing an archive, a version that is not major.minor.patch, and bad arguments", () => {
    const missing = runScript(["1.0.0", sumsFile(`${ARM}  hacopa-darwin-arm64.tar.gz\n`)]);
    expect(missing).toMatchObject({
      exitCode: 1,
      stdout: "",
      stderr: "render-formula: SHA256SUMS has no line for hacopa-darwin-x64.tar.gz\n",
    });
    const version = runScript(["v1.0.0", sumsFile(SUMS)]);
    expect(version).toMatchObject({ exitCode: 1, stdout: "" });
    expect(version.stderr).toContain("is not major.minor.patch");
    const unreadable = runScript(["1.0.0", "/no/such/SHA256SUMS"]);
    expect(unreadable).toMatchObject({
      exitCode: 1,
      stderr: "render-formula: /no/such/SHA256SUMS cannot be read\n",
    });
    for (const args of [
      [],
      ["1.0.0"],
      ["1.0.0", "--unknown"],
      ["1.0.0", "SUMS", "--base-url"],
      ["1.0.0", "SUMS", "--base-url", ""],
      ["--base-url", "--other", "1.0.0", "SUMS"],
    ]) {
      expect(runScript(args).exitCode).toBe(2);
    }
  });
});
