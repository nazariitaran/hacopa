// Writes public/latest.json, { "version": "1.2.0" }, from the newest release tag (vX.Y.Z) of the
// checkout: the file the TUI's update check reads first. A tag exists only once its release does, so
// the file never names a version before it can be installed. With no such tag it removes the file.
// usage: bun scripts/gen-latest.ts <hacopa-checkout> <publicDir>
import { rmSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const [checkout, publicDir] = process.argv.slice(2);
if (!checkout || !publicDir) throw new Error("usage: gen-latest.ts <checkout> <publicDir>");

const { plainVersion, isNewer } = (await import(resolve(checkout, "src/core/update-check.ts"))) as {
  plainVersion: (text: string) => string | undefined;
  isNewer: (latest: string, current: string) => boolean;
};

const git = Bun.spawnSync(["git", "-C", checkout, "tag", "--list", "v*"], { stderr: "pipe" });
if (git.exitCode !== 0) throw new Error(`git tag failed: ${git.stderr.toString().trim()}`);

let newest: string | undefined;
for (const tag of git.stdout.toString().split("\n")) {
  const version = plainVersion(tag.trim());
  if (version !== undefined && (newest === undefined || isNewer(version, newest))) newest = version;
}

const file = join(publicDir, "latest.json");
if (newest === undefined) {
  rmSync(file, { force: true });
  console.log("gen-latest: no release tag, so no latest.json");
} else {
  writeFileSync(file, `${JSON.stringify({ version: newest })}\n`);
  console.log(`gen-latest: latest.json names ${newest}`);
}
