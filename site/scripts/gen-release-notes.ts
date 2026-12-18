// Writes the Release notes page from the checkout's CHANGELOG.md: every released section, newest
// first. The Unreleased section stays off the site, which shows the docs of the newest release.
// usage: bun scripts/gen-release-notes.ts <hacopa-checkout> <outFile>
import { readFileSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";

const [checkout, outFile] = process.argv.slice(2);
if (!checkout || !outFile) throw new Error("usage: gen-release-notes.ts <checkout> <outFile>");

interface Section {
  name: string;
  date?: string;
  body: string;
}
const { parseChangelog, REPOSITORY } = (await import(
  resolve(checkout, "scripts/release-notes.ts")
)) as { parseChangelog: (text: string) => Section[]; REPOSITORY: string };

const released = parseChangelog(readFileSync(resolve(checkout, "CHANGELOG.md"), "utf8")).filter(
  (s) => s.name.toLowerCase() !== "unreleased",
);
if (released.length === 0) throw new Error("CHANGELOG.md has no released section");

const lines = [
  "---",
  "title: Release notes",
  'description: "What changed in each release of hacopa."',
  "---",
  "",
  `What changed in each release of hacopa, newest first. \`brew upgrade hacopa\` installs the newest. Every release is also on [GitHub](${REPOSITORY}/releases).`,
];
for (const section of released) {
  const link = `[on GitHub](${REPOSITORY}/releases/tag/v${section.name})`;
  lines.push(
    "",
    `## ${section.name}`,
    "",
    section.date === undefined ? `Released ${link}.` : `Released ${section.date}, ${link}.`,
    "",
    section.body,
  );
}
writeFileSync(outFile, `${lines.join("\n")}\n`);
console.log(`gen-release-notes: ${released.length} release(s) on the Release notes page`);
