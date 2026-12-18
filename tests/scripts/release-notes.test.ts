import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  draftSection,
  parseChangelog,
  ReleaseNotesError,
  releaseSection,
} from "../../scripts/release-notes.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/release-notes.ts");
const URL = "https://github.com/nazariitaran/hacopa/releases/tag";

const CHANGELOG = `# Changelog

Intro text.

## Unreleased

### Added

- Something new.

## [1.1.0](${URL}/v1.1.0) - 2026-12-20

### Fixed

- A fix.

## [1.0.0] - 2026-12-15

The first release.

### Added

- Tickets.

[1.0.0]: ${URL}/v1.0.0
`;

function folder(): string {
  return mkdtempSync(join(process.env.HACOPA_HOME ?? "", "release-notes-"));
}

function run(args: string[], cwd: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

const GIT_ENV = {
  ...process.env,
  GIT_CONFIG_GLOBAL: "/dev/null",
  GIT_CONFIG_NOSYSTEM: "1",
  GIT_AUTHOR_NAME: "t",
  GIT_AUTHOR_EMAIL: "t@example.com",
  GIT_COMMITTER_NAME: "t",
  GIT_COMMITTER_EMAIL: "t@example.com",
};

function git(cwd: string, ...args: string[]): void {
  const result = Bun.spawnSync(["git", "-C", cwd, ...args], { env: GIT_ENV, stderr: "pipe" });
  if (result.exitCode !== 0) throw new Error(`git ${args.join(" ")}: ${result.stderr}`);
}

function commit(cwd: string, message: string): void {
  git(cwd, "commit", "--allow-empty", "-q", "-m", message);
}

describe("parseChangelog", () => {
  test("reads each section's name, date and body, without the trailing link definitions", () => {
    expect(parseChangelog(CHANGELOG)).toEqual([
      { name: "Unreleased", body: "### Added\n\n- Something new." },
      { name: "1.1.0", date: "2026-12-20", body: "### Fixed\n\n- A fix." },
      { name: "1.0.0", date: "2026-12-15", body: "The first release.\n\n### Added\n\n- Tickets." },
    ]);
  });

  test("reads a ## line inside a fenced code block as the section's text", () => {
    const changelog = [
      "## 1.1.0",
      "",
      "- Pages can show a heading:",
      "",
      "  ````markdown",
      "  ```",
      "## Not a section",
      "  ```",
      "  ````",
      "",
      "~~~",
      "## 1.0.0",
      "~~~~",
      "",
      "```sh ``",
      "## 0.9.0",
      "",
      "- Old.",
    ].join("\n");
    const sections = parseChangelog(changelog);
    expect(sections.map((s) => s.name)).toEqual(["1.1.0", "0.9.0"]);
    expect(sections[0]?.body).toContain("## Not a section");
    expect(sections[0]?.body).toContain("## 1.0.0");
    expect(sections[1]?.body).toBe("- Old.");
  });

  test("refuses two sections for one version and a heading it cannot read", () => {
    expect(() => parseChangelog("## 1.0.0\n\n- a\n\n## [1.0.0]\n\n- b\n")).toThrow(
      "two sections for 1.0.0",
    );
    expect(() => parseChangelog("## 1.0.0 was great\n")).toThrow("bad heading");
  });
});

describe("releaseSection", () => {
  test("is the version's body, with or without a v", () => {
    expect(releaseSection(CHANGELOG, "1.1.0")).toBe("### Fixed\n\n- A fix.");
    expect(releaseSection(CHANGELOG, "v1.0.0")).toBe(
      "The first release.\n\n### Added\n\n- Tickets.",
    );
  });

  test("fails when the version has no section", () => {
    expect(() => releaseSection(CHANGELOG, "1.2.0")).toThrow(ReleaseNotesError);
    expect(() => releaseSection(CHANGELOG, "1.2.0")).toThrow("no section for 1.2.0");
  });

  test("fails when the section is empty or holds only headings", () => {
    const empty = "## [1.2.0] - 2026-12-30\n\n## [1.1.0] - 2026-12-20\n\n- A fix.\n";
    expect(() => releaseSection(empty, "1.2.0")).toThrow("section for 1.2.0 is empty");
    const headings = "## 1.2.0\n\n### Added\n\n### Fixed\n\n## 1.1.0\n\n- A fix.\n";
    expect(() => releaseSection(headings, "1.2.0")).toThrow("section for 1.2.0 is empty");
  });
});

describe("draftSection", () => {
  test("groups feat, perf and fix commits, strips their prefix and leaves the rest out", () => {
    const commits = [
      "feat(tui): open a diagram by clicking it",
      "fix: keep the cursor on the row",
      "docs: explain the plan filter",
      "test(cli): cover search",
      "chore: release 1.1.0",
      "ci: pin the runner",
      "refactor(core): split the parser",
      "perf(store): read tickets in one query",
      "feat(cli)!: rename --body to --text",
      "Merge branch 'feature/x'",
      "fix(core): parse links in tables",
    ].map((subject) => ({ subject, body: "" }));
    commits.push({ subject: "feat: drop the old flag", body: "BREAKING CHANGE: it is gone\n" });
    expect(
      draftSection(commits, "1.2.0", "2026-12-30"),
    ).toBe(`## [1.2.0](${URL}/v1.2.0) - 2026-12-30

### Added

- Open a diagram by clicking it
- **Breaking:** Rename --body to --text
- **Breaking:** Drop the old flag

### Changed

- Read tickets in one query

### Fixed

- Keep the cursor on the row
- Parse links in tables
`);
  });

  test("is only the heading without a feat, fix or perf commit", () => {
    const commits = [{ subject: "docs: a page", body: "" }];
    expect(draftSection(commits, "1.2.0", "2026-12-30")).toBe(
      `## [1.2.0](${URL}/v1.2.0) - 2026-12-30\n`,
    );
  });

  test("a drafted section reads back as the same version", () => {
    const draft = draftSection([{ subject: "fix: a bug", body: "" }], "1.2.0", "2026-12-30");
    expect(releaseSection(`# Changelog\n\n${draft}`, "1.2.0")).toBe("### Fixed\n\n- A bug");
  });
});

describe("release-notes script", () => {
  test("section prints the version's notes and fails on a missing or empty one", () => {
    const dir = folder();
    writeFileSync(join(dir, "CHANGELOG.md"), `${CHANGELOG}\n## 0.9.0\n`);
    expect(run(["section", "1.1.0"], dir)).toEqual({
      exitCode: 0,
      stdout: "### Fixed\n\n- A fix.\n",
      stderr: "",
    });
    expect(run(["section", "1.3.0"], dir)).toMatchObject({
      exitCode: 1,
      stdout: "",
      stderr: "release-notes: CHANGELOG.md has no section for 1.3.0\n",
    });
    expect(run(["section", "0.9.0"], dir)).toMatchObject({
      exitCode: 1,
      stderr: "release-notes: CHANGELOG.md's section for 0.9.0 is empty\n",
    });
    expect(run(["section", "1.1.0", join(dir, "missing.md")], dir).exitCode).toBe(1);
  });

  test("the repository's CHANGELOG.md has notes for the package.json version", () => {
    const root = join(import.meta.dir, "../..");
    const { version } = JSON.parse(readFileSync(join(root, "package.json"), "utf8"));
    expect(run(["section", version], root).exitCode).toBe(0);
  });

  test("draft reads the commits since the newest v* tag", () => {
    const dir = folder();
    git(dir, "init", "-q");
    writeFileSync(join(dir, "package.json"), '{ "version": "2.0.0" }\n');
    commit(dir, "feat: before the release");
    git(dir, "tag", "v1.0.0");
    commit(dir, "fix: after the release");
    git(dir, "checkout", "-q", "-b", "side");
    commit(dir, "feat: on a branch");
    git(dir, "checkout", "-q", "-");
    git(dir, "merge", "-q", "--no-ff", "-m", "Merge branch 'side'", "side");
    commit(dir, "docs: a page");

    const drafted = run(["draft"], dir);
    expect(drafted.exitCode).toBe(0);
    expect(drafted.stdout).toMatch(
      new RegExp(
        `^## \\[2\\.0\\.0\\]\\(${URL}/v2\\.0\\.0\\) - \\d{4}-\\d{2}-\\d{2}\n\n### Added\n\n- On a branch\n\n### Fixed\n\n- After the release\n$`,
      ),
    );
    expect(run(["draft", "v2.1.0"], dir).stdout).toStartWith(`## [2.1.0](${URL}/v2.1.0)`);
  });

  test("draft with no tag reads all the history, and says when nothing qualifies", () => {
    const dir = folder();
    git(dir, "init", "-q");
    commit(dir, "feat: the first thing");
    expect(run(["draft", "0.1.0"], dir).stdout).toEndWith("### Added\n\n- The first thing\n");
    git(dir, "tag", "v0.1.0");
    commit(dir, "test: a test");
    expect(run(["draft", "0.2.0"], dir)).toMatchObject({
      exitCode: 0,
      stderr: "release-notes: no feat, fix or perf commit since v0.1.0\n",
    });
  });

  test("refuses an unknown command", () => {
    expect(run(["publish"], folder())).toMatchObject({ exitCode: 1, stdout: "" });
  });
});
