import { readFileSync } from "node:fs";
import { join } from "node:path";

import { SKILL_TOPICS } from "../../src/core/agent-skill.ts";

const SKILL_FOLDER = join(import.meta.dir, "../../src/core/skill");
/** The stub hacopa installs. */
export const STUB_PATH = join(SKILL_FOLDER, "SKILL.md");
export const LINKED_SKILL_PATH = join(import.meta.dir, "../../.claude/skills/hacopa/SKILL.md");
/** What `hacopa skill show` prints: the core, then each topic, in the order the examples run. */
export const PARTS = ["core", ...SKILL_TOPICS].map((name) => ({
  name,
  path: join(SKILL_FOLDER, `${name}.md`),
}));

export type CodeBlock = { lang: string; lines: string[] };

/** A line of an `sh` block and the outcome its trailing comment states; no comment means exit 0. */
export type ShellLine = {
  block: number;
  shell: string;
  exit: number;
  code?: string;
  rule?: string;
};

export function stubText(): string {
  return readFileSync(STUB_PATH, "utf8");
}

export function partText(path: string): string {
  return readFileSync(path, "utf8");
}

/** Every part, one after another. */
export function skillText(): string {
  return PARTS.map((part) => partText(part.path)).join("\n");
}

export function frontMatter(text: string): Record<string, string> {
  const match = /^---\n([\s\S]*?)\n---\n/.exec(text);
  if (match === null) return {};
  const fields: Record<string, string> = {};
  for (const line of (match[1] ?? "").split("\n")) {
    const colon = line.indexOf(":");
    if (colon > 0) fields[line.slice(0, colon).trim()] = line.slice(colon + 1).trim();
  }
  return fields;
}

/** Fenced blocks with ``` or ~~~, indented or not; the language is the info string's first word. */
export function codeBlocks(text: string): CodeBlock[] {
  return [...text.matchAll(/^[ \t]*(`{3,}|~{3,})([^\n]*)\n([\s\S]*?)^[ \t]*\1[`~]*[ \t]*$/gm)].map(
    (match) => ({
      lang: (match[2] ?? "").trim().split(/[^\w-]/)[0] ?? "",
      lines: (match[3] ?? "").split("\n").filter((line) => line.trim() !== ""),
    }),
  );
}

const OUTCOME = /\s+# exits (\d+)(?:, code: ([a-z-]+))?(?:, rule: ([a-z-]+))?$/;

export function shellLines(text: string): ShellLine[] {
  return codeBlocks(text).flatMap((block, index) =>
    block.lang !== "sh"
      ? []
      : block.lines.map((line) => {
          const match = OUTCOME.exec(line);
          if (match === null) {
            if (line.includes(" # ")) throw new Error(`unreadable outcome comment: ${line}`);
            return { block: index, shell: line, exit: 0 };
          }
          return {
            block: index,
            shell: line.slice(0, match.index),
            exit: Number(match[1]),
            ...(match[2] === undefined ? {} : { code: match[2] }),
            ...(match[3] === undefined ? {} : { rule: match[3] }),
          };
        }),
  );
}

/** The hacopa call that ends the line's pipeline, as in `printf ... | hacopa ticket create ...`. */
export function finalHacopaCall(shell: string): string | undefined {
  const last = shell.split(/[|;&]/).at(-1)?.trim() ?? "";
  return /^hacopa(\s|$)/.test(last) ? last : undefined;
}

/**
 * Every hacopa call on the line: at its start, indented or not, or after `|`, `;`, `&&`, `||`, `(`
 * or a backtick, a command substitution's included.
 */
export function hacopaCalls(shell: string): string[] {
  return [...shell.matchAll(/(?:^|[|;&(`])\s*(hacopa(?:\s[^|;&)`]*)?)(?=$|[|;&)`])/g)].map(
    (match) => (match[1] ?? "").trim(),
  );
}
