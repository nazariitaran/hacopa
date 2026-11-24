import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";

const ASSETS = join(
  dirname(Bun.resolveSync("@opentui/core/parser.worker", import.meta.dir)),
  "assets",
);

/** Each grammar OpenTUI bundles, with its highlight query. */
export const BUNDLED_QUERIES: readonly (readonly [grammar: string, query: string])[] = [
  "javascript",
  "typescript",
  "typescriptreact",
  "zig",
  "markdown",
  "markdown_inline",
].map((grammar) => [grammar, readFileSync(join(ASSETS, grammar, "highlights.scm"), "utf8")]);

// Capture names in a query file: an @name outside strings and comments.
export function captureNames(query: string): string[] {
  const names = new Set<string>();
  let at = 0;
  while (at < query.length) {
    const char = query[at];
    if (char === '"') {
      at += 1;
      while (at < query.length && query[at] !== '"') at += query[at] === "\\" ? 2 : 1;
      at += 1;
    } else if (char === ";") {
      while (at < query.length && query[at] !== "\n") at += 1;
    } else if (char === "@") {
      const match = /^@([A-Za-z_][\w.-]*)/.exec(query.slice(at));
      if (match?.[1]) names.add(match[1]);
      at += match?.[0].length ?? 1;
    } else {
      at += 1;
    }
  }
  return [...names].sort();
}
