import { readFileSync } from "node:fs";
import { join } from "node:path";

export const SKILL_PATH = join(import.meta.dir, "../../skill/hacopa/SKILL.md");
export const LINKED_SKILL_PATH = join(import.meta.dir, "../../.claude/skills/hacopa/SKILL.md");

export type CodeBlock = { lang: string; lines: string[] };

/** A line of an `sh` block and the outcome its trailing comment states; no comment means exit 0. */
export type ShellLine = {
  block: number;
  shell: string;
  exit: number;
  code?: string;
  rule?: string;
};

export function skillText(): string {
  return readFileSync(SKILL_PATH, "utf8");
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

export function codeBlocks(text: string): CodeBlock[] {
  return [...text.matchAll(/^```(\w*)\n([\s\S]*?)^```$/gm)].map((match) => ({
    lang: match[1] ?? "",
    lines: (match[2] ?? "").split("\n").filter((line) => line.trim() !== ""),
  }));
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
  const last = shell.split(" | ").at(-1)?.trim() ?? "";
  return last.startsWith("hacopa ") ? last : undefined;
}

/** Every hacopa call on the line, a command substitution's included. */
export function hacopaCalls(shell: string): string[] {
  return [...shell.matchAll(/(?:^|[|(]\s*)(hacopa [^|)]*)/g)].map((match) =>
    (match[1] ?? "").trim(),
  );
}
