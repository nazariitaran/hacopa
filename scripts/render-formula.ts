// Prints `Formula/hacopa.rb` for the tap `nazariitaran/homebrew-tap`, from a release's version and
// its SHA256SUMS. The formula installs the macOS and the Linux archives.
// Usage: bun scripts/render-formula.ts <version> <SHA256SUMS> [--base-url <url>]
// The archives' URLs name the release's tag, never `latest`, since each SHA-256 pins one file.
// `--base-url` replaces the release's download folder, as a local tap's `file://` test does.
import { readFileSync } from "node:fs";

const REPOSITORY = "https://github.com/nazariitaran/hacopa";
const ARCHIVES = {
  macArm: "hacopa-darwin-arm64.tar.gz",
  macIntel: "hacopa-darwin-x64.tar.gz",
  linuxArm: "hacopa-linux-arm64.tar.gz",
  linuxIntel: "hacopa-linux-x64.tar.gz",
} as const;

type Sums = Record<keyof typeof ARCHIVES, string>;

export class FormulaError extends Error {}

/** The SHA-256 of each archive the formula needs, read from a `shasum -a 256` listing. */
export function archiveSums(listing: string): Sums {
  const sums = new Map<string, string>();
  for (const line of listing.split(/\r?\n/)) {
    if (line.trim() === "") continue;
    const match = /^([0-9a-f]{64}) [ *](\S+)$/.exec(line);
    if (match === null) throw new FormulaError(`SHA256SUMS has a line that is not a sum: ${line}`);
    const name = match[2] as string;
    if (sums.has(name)) throw new FormulaError(`SHA256SUMS lists ${name} twice`);
    sums.set(name, match[1] as string);
  }
  const sumOf = (name: string) => {
    const sum = sums.get(name);
    if (sum === undefined) throw new FormulaError(`SHA256SUMS has no line for ${name}`);
    return sum;
  };
  return {
    macArm: sumOf(ARCHIVES.macArm),
    macIntel: sumOf(ARCHIVES.macIntel),
    linuxArm: sumOf(ARCHIVES.linuxArm),
    linuxIntel: sumOf(ARCHIVES.linuxIntel),
  };
}

/** The folder a base URL names, as a URL ending in a slash; http, https and file only. */
function folderUrl(base: string): URL {
  let url: URL;
  try {
    url = new URL(base.endsWith("/") ? base : `${base}/`);
  } catch {
    throw new FormulaError(`the base URL ${base} is not a URL`);
  }
  if (
    !["http:", "https:", "file:"].includes(url.protocol) ||
    url.search !== "" ||
    url.hash !== ""
  ) {
    throw new FormulaError(`the base URL ${base} is not an http, https or file URL of a folder`);
  }
  return url;
}

export function renderFormula(options: { version: string; sums: Sums; baseUrl?: string }): string {
  const { version, sums } = options;
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new FormulaError(`the version ${version} is not major.minor.patch`);
  }
  const folder = folderUrl(options.baseUrl ?? `${REPOSITORY}/releases/download/v${version}`);
  const urlOf = (archive: string) => new URL(archive, folder).href;
  // Homebrew reads the version from the release's URL and calls a version line redundant there;
  // another base URL need not carry it.
  const versionLine = options.baseUrl === undefined ? "" : `  version "${version}"\n`;
  // The macOS requirement sits inside `on_macos`: at the top level Homebrew refuses Linux with it.
  return `class Hacopa < Formula
  desc "Terminal project tracker for people and their coding agents"
  homepage "${REPOSITORY}"
${versionLine}  license "MIT"

  on_macos do
    depends_on macos: :ventura

    on_arm do
      url "${urlOf(ARCHIVES.macArm)}"
      sha256 "${sums.macArm}"
    end
    on_intel do
      url "${urlOf(ARCHIVES.macIntel)}"
      sha256 "${sums.macIntel}"
    end
  end

  on_linux do
    on_arm do
      url "${urlOf(ARCHIVES.linuxArm)}"
      sha256 "${sums.linuxArm}"
    end
    on_intel do
      url "${urlOf(ARCHIVES.linuxIntel)}"
      sha256 "${sums.linuxIntel}"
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
`;
}

function main(argv: readonly string[]): void {
  const args = [...argv];
  let baseUrl: string | undefined;
  const at = args.indexOf("--base-url");
  if (at >= 0) {
    baseUrl = args[at + 1];
    args.splice(at, 2);
  }
  const flagLike = (value: string | undefined) =>
    value === undefined || value === "" || value.startsWith("-");
  if (args.length !== 2 || args.some(flagLike) || (at >= 0 && flagLike(baseUrl))) {
    process.stderr.write(
      "usage: bun scripts/render-formula.ts <version> <SHA256SUMS> [--base-url <url>]\n",
    );
    process.exit(2);
  }
  const [version, sumsFile] = args as [string, string];
  let listing: string;
  try {
    listing = readFileSync(sumsFile, "utf8");
  } catch {
    throw new FormulaError(`${sumsFile} cannot be read`);
  }
  const sums = archiveSums(listing);
  process.stdout.write(
    renderFormula({ version, sums, ...(baseUrl === undefined ? {} : { baseUrl }) }),
  );
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof FormulaError)) throw error;
    process.stderr.write(`render-formula: ${error.message}\n`);
    process.exitCode = 1;
  }
}
