// Builds the release files into an empty folder: `hacopa-<os>-<arch>.tar.gz` for macOS and Linux
// (glibc), arm64 and x64, each holding the binary and the LICENSE, `SHA256SUMS` for the four
// archives, and the four bare binaries, which the release workflow attests.
// Usage: bun scripts/build-release.ts <out-folder>
// Runs only on macOS, which `codesign` needs. It installs the OpenTUI packages of the four targets
// into this checkout's node_modules, from the lockfile, then builds this checkout's source.
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const REPO = join(import.meta.dir, "..");

export const TARGETS = [
  { target: "bun-darwin-arm64", name: "hacopa-darwin-arm64", os: "darwin", arch: "arm64" },
  { target: "bun-darwin-x64", name: "hacopa-darwin-x64", os: "darwin", arch: "x64" },
  { target: "bun-linux-arm64", name: "hacopa-linux-arm64", os: "linux", arch: "arm64" },
  { target: "bun-linux-x64", name: "hacopa-linux-x64", os: "linux", arch: "x64" },
] as const;

export const BUILD_FLAGS = [
  "--compile",
  // Identifiers stay, so a logged stack names its functions; splitting and bytecode make the
  // binary start faster than the source does.
  "--minify-whitespace",
  "--minify-syntax",
  "--splitting",
  "--bytecode",
  "--format",
  "esm",
  // A compiled binary otherwise reads the `.env` and runs the `bunfig.toml` preload of whatever
  // folder the user runs it in.
  "--no-compile-autoload-dotenv",
  "--no-compile-autoload-bunfig",
  // `bun build` defines NODE_ENV as development, which bundles development React: it records a
  // performance measure on every commit and never clears them.
  "--define",
  'process.env.NODE_ENV="production"',
  // OpenTUI's React DevTools branch becomes dead code, so its import is not bundled.
  "--define",
  'process.env.DEV="false"',
  // OpenTUI imports Tree-sitter lazily; hacopa never installs it.
  "--external",
  "web-tree-sitter",
  // On Linux OpenTUI imports its musl library only when OPENTUI_LIBC is musl; the release is glibc.
  "--external",
  "@opentui/core-linux-arm64-musl",
  "--external",
  "@opentui/core-linux-x64-musl",
];

/**
 * Text only React's production reconciler carries, and text only the development builds of the
 * reconciler, of React and of its JSX runtime carry.
 */
const PRODUCTION_REACT = "Minified React error";
const DEVELOPMENT_REACT = [
  "Each child in a list should have a unique",
  "Can't call %s on a component that is not yet mounted",
  'A props object containing a "key" prop is being spread into JSX',
];

/** `shasum -a 256` output for the files, in the order given. */
export function sha256sums(files: readonly { name: string; bytes: Uint8Array }[]): string {
  return files
    .map(
      ({ name, bytes }) =>
        `${new Bun.CryptoHasher("sha256").update(bytes).digest("hex")}  ${name}\n`,
    )
    .join("");
}

/** Whether a built binary bundles React's production builds and none of its development ones. */
export function bundlesProductionReact(binary: Uint8Array): boolean {
  const text = Buffer.from(binary.buffer, binary.byteOffset, binary.byteLength);
  return text.includes(PRODUCTION_REACT) && DEVELOPMENT_REACT.every((mark) => !text.includes(mark));
}

class BuildError extends Error {}

function run(argv: string[], options: { cwd?: string; env?: Record<string, string> } = {}): string {
  const result = Bun.spawnSync(argv, {
    cwd: options.cwd ?? REPO,
    env: options.env ?? process.env,
    stdout: "pipe",
    stderr: "pipe",
  });
  if (result.exitCode !== 0) {
    const output = `${result.stdout.toString()}${result.stderr.toString()}`.trim();
    throw new BuildError(`${argv.slice(0, 3).join(" ")} exited with ${result.exitCode}\n${output}`);
  }
  return result.stdout.toString();
}

function say(line: string): void {
  process.stdout.write(`${line}\n`);
}

/** Builds, checks and packs one target into `staged`; returns its archive's name. */
function buildTarget(
  { target, name, os, arch }: (typeof TARGETS)[number],
  scratch: string,
  staged: string,
  version: string,
): string {
  const binary = join(staged, name);
  say(`building ${name}`);
  const entry = join(REPO, "src/main.ts");
  run(["bun", "build", ...BUILD_FLAGS, `--target=${target}`, entry, "--outfile", binary], {
    cwd: scratch,
  });
  if (!bundlesProductionReact(readFileSync(binary))) {
    throw new BuildError(`${name} bundles a development build of React`);
  }
  if (os === "darwin") {
    // Apple silicon runs only a signed binary, and the payload appended to Bun's runtime breaks
    // the cross-compiled runtime's own signature, so each macOS binary is signed again, ad hoc.
    run(["codesign", "--remove-signature", binary]);
    run(["codesign", "--force", "--sign", "-", "--identifier", "hacopa", binary]);
    run(["codesign", "--verify", "--strict", binary]);
  }
  if (os === process.platform && arch === process.arch) {
    // Even --version opens the log folder, so the run gets a data folder of its own.
    const env = { ...process.env, HACOPA_HOME: mkdtempSync(join(scratch, "home-")) };
    const shown = run([binary, "--version"], { cwd: scratch, env }).trim();
    if (shown !== version) {
      throw new BuildError(`${name} --version prints ${shown}, package.json says ${version}`);
    }
  } else {
    say(`  ${name} is not run here: this host is ${process.platform}-${process.arch}`);
  }
  const pack = mkdtempSync(join(scratch, "pack-"));
  copyFileSync(binary, join(pack, "hacopa"));
  copyFileSync(join(REPO, "LICENSE"), join(pack, "LICENSE"));
  const archive = `${name}.tar.gz`;
  run(
    [
      "tar",
      "--no-xattrs",
      "--no-mac-metadata",
      "--uid",
      "0",
      "--gid",
      "0",
      "--uname",
      "root",
      "--gname",
      "root",
      "-czf",
      join(staged, archive),
      "hacopa",
      "LICENSE",
    ],
    { cwd: pack },
  );
  return archive;
}

function main(argv: readonly string[]): void {
  if (argv.length !== 1 || argv[0]?.startsWith("-")) {
    process.stderr.write("usage: bun scripts/build-release.ts <out-folder>\n");
    process.exit(2);
  }
  const out = resolve(argv[0] as string);
  if (existsSync(out) && (!statSync(out).isDirectory() || readdirSync(out).length > 0)) {
    throw new BuildError(`${out} is not an empty folder`);
  }
  if (process.platform !== "darwin") {
    throw new BuildError("it runs only on macOS, which codesign needs");
  }
  // Made empty now, so a folder that cannot be made fails before the build.
  mkdirSync(out, { recursive: true });
  const version = JSON.parse(readFileSync(join(REPO, "package.json"), "utf8")).version as string;

  say("installing the OpenTUI packages of the macOS and Linux targets");
  run([
    "bun",
    "install",
    "--frozen-lockfile",
    "--os=darwin",
    "--os=linux",
    "--cpu=*",
    "--libc=glibc",
  ]);

  // Each `bun build --compile` leaves a copy of the runtime in its working folder, and the files
  // reach the out folder only once every target passed every check.
  const scratch = mkdtempSync(join(tmpdir(), "hacopa-build-"));
  try {
    const staged = join(scratch, "out");
    mkdirSync(staged);
    const archives = TARGETS.map((target) => buildTarget(target, scratch, staged, version));
    writeFileSync(
      join(staged, "SHA256SUMS"),
      sha256sums(archives.map((name) => ({ name, bytes: readFileSync(join(staged, name)) }))),
    );
    for (const name of readdirSync(staged)) copyFileSync(join(staged, name), join(out, name));
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  say(`hacopa ${version} for macOS and Linux in ${out}:`);
  for (const name of readdirSync(out).sort()) say(`  ${name}`);
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof BuildError)) throw error;
    process.stderr.write(`build-release: ${error.message}\n`);
    process.exitCode = 1;
  }
}
