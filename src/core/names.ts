import { HacopaError } from "./errors.ts";

// Names are printed in tables and on single lines, so a control character in one would break the
// layout or reach the terminal.
const CONTROL = /\p{Cc}/u;

/**
 * The form names are compared in, ignoring case. Every case-insensitive match is made in code with
 * it: SQLite's NOCASE folds only ASCII letters, so the unique indexes are a backstop, not the rule.
 */
export function foldName(name: string): string {
  return name.toLowerCase();
}

export function sameName(a: string, b: string): boolean {
  return foldName(a) === foldName(b);
}

export function compareNames(a: string, b: string): number {
  const x = foldName(a);
  const y = foldName(b);
  return x < y ? -1 : x > y ? 1 : 0;
}

export function checkName(name: string, what: string, rule: string): void {
  if (name.trim() === "") {
    throw new HacopaError("validation", `a ${what} cannot be blank`, { rule });
  }
  if (CONTROL.test(name)) {
    throw new HacopaError("validation", `a ${what} cannot contain a control character`, { rule });
  }
}
