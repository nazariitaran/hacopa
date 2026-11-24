import { type BlockProblem, checkBlocks } from "../../core/markdown/block-check.ts";
import { type ParsedPage, type Problem, parsePage } from "../../core/markdown/segments.ts";

export type PageProblem = Problem | BlockProblem;

/**
 * A parsed page's problems, the parser's then what the block specs refuse, which the reader's line
 * above the page and the save notice count.
 */
export function problemsOf(page: ParsedPage): readonly PageProblem[] {
  return [...page.problems, ...checkBlocks(page)];
}

/** The problems a saved page's notice counts. */
export function pageProblems(body: string): readonly PageProblem[] {
  return problemsOf(parsePage(body));
}

/** The editor's text for a stored body; an empty page is empty text. */
export function editorText(body: string | null): string {
  return body ?? "";
}

/** The body the editor's text stores; empty text is an empty page. */
export function storedText(text: string): string | null {
  return text === "" ? null : text;
}

/** What the editor says when a reload replaced its text with the page's. */
export function reloadedNotice(name: string): string {
  return `page "${name}" reloaded; your changes were dropped`;
}

/** `page "Name" saved; 2 problems, the first on line 4`. */
export function savedNotice(name: string, problems: readonly PageProblem[]): string {
  const saved = `page "${name}" saved`;
  if (problems.length === 0) return `${saved}; no problems`;
  const first = problems.reduce((least, problem) => Math.min(least, problem.line), Infinity);
  if (problems.length === 1) return `${saved}; 1 problem, on line ${first}`;
  return `${saved}; ${problems.length} problems, the first on line ${first}`;
}
