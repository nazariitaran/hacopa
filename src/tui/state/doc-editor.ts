import { checkDiagram } from "../../core/markdown/diagram/check.ts";
import {
  checkPage,
  type PageCheckProblem,
  type PageCheckProject,
} from "../../core/markdown/page-check.ts";
import { type ParsedPage, parsePage } from "../../core/markdown/segments.ts";

export type PageProblem = PageCheckProblem;

/**
 * A parsed page's problems from `checkPage()`: the parser's, the block specs', the Mermaid
 * fences', unknown statuses and milestones, and broken links, which the reader's line above the
 * page and the save notice count.
 */
export function problemsOf(page: ParsedPage, project?: PageCheckProject): readonly PageProblem[] {
  return checkPage(page, project, checkDiagram);
}

/** The problems a saved page's notice counts. */
export function pageProblems(body: string, project?: PageCheckProject): readonly PageProblem[] {
  return problemsOf(parsePage(body), project);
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
