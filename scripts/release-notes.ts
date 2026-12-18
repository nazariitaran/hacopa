// Release notes from CHANGELOG.md, run from the repository's root.
// Usage:
//   bun scripts/release-notes.ts draft [<version>]
//     prints a section for <version> (package.json's by default) from the feat, fix and perf commits
//     since the newest v* tag; a person edits it into CHANGELOG.md before tagging
//   bun scripts/release-notes.ts section <version> [<changelog>]
//     prints the body of the version's section, the release's notes; fails when it is missing or empty
// No dependency, so the release workflow runs it before `bun install`.
import { readFileSync } from "node:fs";

export const REPOSITORY = "https://github.com/nazariitaran/hacopa";

export class ReleaseNotesError extends Error {}

export interface Commit {
  subject: string;
  body: string;
}

export interface Section {
  /** `Unreleased`, or the version without a `v`. */
  name: string;
  date?: string;
  /** The lines under the heading, trimmed. */
  body: string;
}

// `## Unreleased`, `## [1.2.0] - 2026-12-18`, `## [1.2.0](url) - 2026-12-18` or `## 1.2.0`.
const HEADING = /^## +(?:\[([^\]]+)\](?:\([^)]*\))?|(\S+))(?: +- +(\S+))? *$/;
const LINK_DEFINITION = /^ {0,3}\[[^\]]+\]: *\S/;
// Any indent, since a fence inside a list item is indented with it.
const FENCE = /^\s*(`{3,}|~{3,})(.*)$/;

/** The changelog's `##` sections in file order; the trailing link definitions are no section's. */
export function parseChangelog(text: string): Section[] {
  const sections: { name: string; date?: string; lines: string[] }[] = [];
  let fence: string | undefined;
  for (const line of text.split(/\r?\n/)) {
    const marker = FENCE.exec(line);
    const run = marker?.[1] ?? "";
    const info = marker?.[2] ?? "";
    if (fence !== undefined) {
      if (run[0] === fence[0] && run.length >= fence.length && info.trim() === "")
        fence = undefined;
      sections.at(-1)?.lines.push(line);
      continue;
    }
    if (marker !== null && !(run[0] === "`" && info.includes("`"))) fence = run;
    if (line.startsWith("## ")) {
      const match = HEADING.exec(line);
      if (match === null) throw new ReleaseNotesError(`CHANGELOG.md has a bad heading: ${line}`);
      const name = (match[1] ?? match[2] ?? "").replace(/^v/, "");
      if (sections.some((s) => s.name.toLowerCase() === name.toLowerCase()))
        throw new ReleaseNotesError(`CHANGELOG.md has two sections for ${name}`);
      sections.push({ name, ...(match[3] === undefined ? {} : { date: match[3] }), lines: [] });
    } else {
      sections.at(-1)?.lines.push(line);
    }
  }
  const last = sections.at(-1);
  if (last !== undefined) {
    while (last.lines.length > 0) {
      const line = last.lines.at(-1) as string;
      if (line.trim() !== "" && !LINK_DEFINITION.test(line)) break;
      last.lines.pop();
    }
  }
  return sections.map(({ lines, ...rest }) => ({ ...rest, body: lines.join("\n").trim() }));
}

/** The notes of a release: its section's body. Fails when it is missing or holds only headings. */
export function releaseSection(changelog: string, version: string): string {
  const plain = version.replace(/^v/, "");
  const section = parseChangelog(changelog).find((s) => s.name === plain);
  if (section === undefined)
    throw new ReleaseNotesError(`CHANGELOG.md has no section for ${plain}`);
  const content = section.body.split("\n").filter((l) => l.trim() !== "" && !l.startsWith("#"));
  if (content.length === 0)
    throw new ReleaseNotesError(`CHANGELOG.md's section for ${plain} is empty`);
  return section.body;
}

// perf goes under Changed: Keep a Changelog has no performance group, and a speed-up changes how
// something that exists behaves.
const GROUPS = { feat: "Added", perf: "Changed", fix: "Fixed" } as const;
const SUBJECT = /^(\w+)(?:\([^)]*\))?(!)?: +(.+)$/;

/** A changelog section drafted from commits, oldest first; other commit types are left out. */
export function draftSection(commits: Commit[], version: string, date: string): string {
  const entries: Record<string, string[]> = { Added: [], Changed: [], Fixed: [] };
  for (const commit of commits) {
    const match = SUBJECT.exec(commit.subject.trim());
    if (match === null) continue;
    const group = GROUPS[match[1] as keyof typeof GROUPS];
    if (group === undefined) continue;
    const text = (match[3] as string).trim();
    const breaking = match[2] === "!" || /^BREAKING[ -]CHANGE: /m.test(commit.body);
    const entry = `${text[0]?.toUpperCase()}${text.slice(1)}`;
    entries[group]?.push(breaking ? `**Breaking:** ${entry}` : entry);
  }
  const lines = [`## [${version}](${REPOSITORY}/releases/tag/v${version}) - ${date}`];
  for (const [group, list] of Object.entries(entries)) {
    if (list.length > 0) lines.push("", `### ${group}`, "", ...list.map((e) => `- ${e}`));
  }
  return `${lines.join("\n")}\n`;
}

function git(cwd: string, args: string[]): { ok: boolean; out: string } {
  const run = Bun.spawnSync(["git", "-C", cwd, ...args], { stdout: "pipe", stderr: "pipe" });
  return { ok: run.exitCode === 0, out: run.stdout.toString() };
}

/** The commits since the newest v* tag behind HEAD, oldest first, merges left out. */
export function commitsSinceLastTag(cwd: string): { tag?: string; commits: Commit[] } {
  const described = git(cwd, ["describe", "--tags", "--abbrev=0", "--match", "v[0-9]*"]);
  const tag = described.ok ? described.out.trim() : undefined;
  const log = git(cwd, [
    "log",
    "--no-merges",
    "--reverse",
    "--format=%s%x1f%b%x1e",
    tag === undefined ? "HEAD" : `${tag}..HEAD`,
  ]);
  if (!log.ok) throw new ReleaseNotesError(`git log failed in ${cwd}`);
  const commits = log.out
    .split("\x1e")
    .filter((record) => record.trim() !== "")
    .map((record) => {
      const [subject = "", body = ""] = record.replace(/^\n/, "").split("\x1f");
      return { subject, body };
    });
  return { ...(tag === undefined ? {} : { tag }), commits };
}

function read(path: string): string {
  try {
    return readFileSync(path, "utf8");
  } catch {
    throw new ReleaseNotesError(`${path} cannot be read`);
  }
}

const USAGE = "usage: release-notes.ts draft [<version>] | section <version> [<changelog>]";

function main(args: string[]): void {
  const [command, ...rest] = args;
  if (command === "draft" && rest.length <= 1) {
    const version =
      rest[0]?.replace(/^v/, "") ??
      (JSON.parse(read("package.json")) as { version: string }).version;
    const { tag, commits } = commitsSinceLastTag(process.cwd());
    const draft = draftSection(commits, version, new Date().toISOString().slice(0, 10));
    process.stdout.write(draft);
    if (!draft.includes("\n### "))
      process.stderr.write(
        `release-notes: no feat, fix or perf commit since ${tag ?? "the start"}\n`,
      );
  } else if (command === "section" && rest.length >= 1 && rest.length <= 2) {
    process.stdout.write(`${releaseSection(read(rest[1] ?? "CHANGELOG.md"), rest[0] as string)}\n`);
  } else {
    throw new ReleaseNotesError(USAGE);
  }
}

if (import.meta.main) {
  try {
    main(process.argv.slice(2));
  } catch (error) {
    if (!(error instanceof ReleaseNotesError)) throw error;
    process.stderr.write(`release-notes: ${error.message}\n`);
    process.exitCode = 1;
  }
}
