import type { DiagramCheck } from "../diagram/check.ts";
import { mermaidFences } from "../diagram/fences.ts";
import type { DiagramRule } from "../diagram/source.ts";
import { leafName } from "../doc-tree.ts";
import { foldName } from "../names.ts";
import { pagePath } from "../open-target.ts";
import { type BlockRule, checkBlocks } from "./block-check.ts";
import { blockSpec, type ProjectReference } from "./block-specs.ts";
import { type ParsedPage, type ProblemRule, segmentsOf, walk } from "./segments.ts";

/** Project-aware rules checked after the parser and the block specs. */
export type ProjectRule =
  | "unknown-status"
  | "unknown-milestone"
  | "unknown-plan"
  | "unknown-page"
  | "unknown-ticket";

/** A Mermaid parser's problems, as page rules. */
export type DiagramPageRule = "diagram-syntax" | "diagram-too-large";

/** Every rule `checkPage()` can report, in the order the checker runs. */
export const PAGE_CHECK_RULES = [
  "unknown-block",
  "stray-close",
  "unclosed-block",
  "unclosed-fence",
  "unclosed-html",
  "too-deep",
  "unknown-attribute",
  "bad-value",
  "missing-attribute",
  "misplaced-block",
  "diagram-syntax",
  "diagram-too-large",
  "unknown-status",
  "unknown-milestone",
  "unknown-plan",
  "unknown-page",
  "unknown-ticket",
] as const satisfies readonly (ProblemRule | BlockRule | DiagramPageRule | ProjectRule)[];

export type PageCheckRule = (typeof PAGE_CHECK_RULES)[number];

export interface PageCheckProblem {
  /** 1-based page line. */
  readonly line: number;
  readonly rule: PageCheckRule;
  readonly message: string;
}

/** What `checkPage()` asks the project when checking statuses, milestones, plans and links. */
export interface PageCheckProject {
  hasStatus?(name: string): boolean;
  hasMilestone?(name: string): boolean;
  hasPlan?(name: string): boolean;
  /** Whether a page is at the path a wiki link gives: its folder's path, then its name. */
  hasPage?(path: string): boolean;
  /** The path of a page named as `path`'s last part, which a link leaving out folders meant. */
  pathOfName?(path: string): string | undefined;
  hasTicket?(id: number): boolean;
}

/** A page as the checker sees it: its path, or its name and the path of its folder. */
export type PageCheckPage = string | { readonly name: string; readonly folder: string | null };

export interface PageCheckProjectInput {
  readonly statuses?: readonly (string | { readonly name: string })[];
  readonly milestones?: readonly (string | { readonly name: string })[];
  readonly plans?: readonly (string | { readonly name: string })[];
  readonly pages?: readonly PageCheckPage[];
  readonly tickets?: readonly (number | { readonly id: number })[];
}

function foldedNames(items: readonly (string | { readonly name: string })[]): ReadonlySet<string> {
  const set = new Set<string>();
  for (const item of items) set.add(foldName(typeof item === "string" ? item : item.name));
  return set;
}

function pagePaths(pages: readonly PageCheckPage[]): {
  readonly paths: ReadonlySet<string>;
  readonly byName: ReadonlyMap<string, string>;
} {
  const paths = new Set<string>();
  const byName = new Map<string, string>();
  for (const page of pages) {
    const path = typeof page === "string" ? page : pagePath(page);
    paths.add(foldName(path));
    byName.set(foldName(leafName(path)), path);
  }
  return { paths, byName };
}

/** Builds a reusable project index for `checkPage()`, matching names ignoring case. */
export function pageCheckProject(input: PageCheckProjectInput): PageCheckProject {
  const statuses = input.statuses === undefined ? undefined : foldedNames(input.statuses);
  const milestones = input.milestones === undefined ? undefined : foldedNames(input.milestones);
  const plans = input.plans === undefined ? undefined : foldedNames(input.plans);
  const pages = input.pages === undefined ? undefined : pagePaths(input.pages);
  const tickets =
    input.tickets === undefined
      ? undefined
      : new Set(input.tickets.map((item) => (typeof item === "number" ? item : item.id)));
  return {
    ...(statuses === undefined
      ? {}
      : { hasStatus: (name: string) => statuses.has(foldName(name)) }),
    ...(milestones === undefined
      ? {}
      : { hasMilestone: (name: string) => milestones.has(foldName(name)) }),
    ...(plans === undefined ? {} : { hasPlan: (name: string) => plans.has(foldName(name)) }),
    ...(pages === undefined
      ? {}
      : {
          hasPage: (path: string) => pages.paths.has(foldName(path)),
          pathOfName: (path: string) => pages.byName.get(foldName(leafName(path))),
        }),
    ...(tickets === undefined ? {} : { hasTicket: (id: number) => tickets.has(id) }),
  };
}

/** What project data a parsed page's blocks and links refer to, so callers can load only what is needed. */
export interface PageReferences {
  readonly hasStatus: boolean;
  readonly hasMilestone: boolean;
  readonly hasPlan: boolean;
  readonly hasPageLink: boolean;
  readonly ticketIds: ReadonlySet<number>;
}

/** What a block's attributes can name, in the order the checker looks them up, with the rule each breaks. */
const REFERENCES = [
  { refersTo: "status", rule: "unknown-status" },
  { refersTo: "milestone", rule: "unknown-milestone" },
  { refersTo: "plan", rule: "unknown-plan" },
] as const satisfies readonly { refersTo: ProjectReference; rule: ProjectRule }[];

/** Each attribute a block gives that names something in the project, with its value. */
function namedValues(
  page: ParsedPage,
  visit: (refersTo: ProjectReference, value: string, line: number) => void,
): void {
  walk(page.nodes, (node) => {
    if (node.kind === "markdown") return;
    const spec = blockSpec(node.name);
    if (spec === undefined) return;
    for (const attribute of spec.attributes) {
      const value = node.attrs[attribute.name];
      if (attribute.refersTo !== undefined && value !== undefined) {
        visit(attribute.refersTo, value, node.line + 1);
      }
    }
  });
}

/** Scans a parsed page for attributes naming statuses, milestones and plans, and for wiki links. */
export function pageReferences(page: ParsedPage, scanLinks = true): PageReferences {
  const named = new Set<ProjectReference>();
  namedValues(page, (refersTo) => named.add(refersTo));
  let hasPageLink = false;
  const ticketIds = new Set<number>();
  if (scanLinks) {
    for (const segment of segmentsOf(page)) {
      for (const token of segment.tokens) {
        if (token.page !== undefined) hasPageLink = true;
        if (token.ticket !== undefined) ticketIds.add(token.ticket);
      }
    }
  }
  return {
    hasStatus: named.has("status"),
    hasMilestone: named.has("milestone"),
    hasPlan: named.has("plan"),
    hasPageLink,
    ticketIds,
  };
}

/**
 * Reads a Mermaid fence's source for its problems: `checkDiagram()`. It is passed in so that a
 * caller checking pages with no Mermaid fence does not load the diagram parsers; such a caller
 * passes `null`, after finding no fence with `mermaidFences()`.
 */
export type DiagramChecker = (source: string) => DiagramCheck;

const DIAGRAM_RULES: { readonly [R in DiagramRule]: DiagramPageRule } = {
  syntax: "diagram-syntax",
  "too-large": "diagram-too-large",
};

/** The problems of the page's Mermaid fences of a drawn kind, at their page lines. */
function diagramProblems(
  page: ParsedPage,
  checkDiagram: DiagramChecker | null,
): PageCheckProblem[] {
  const fences = mermaidFences(page);
  if (fences.length === 0) return [];
  if (checkDiagram === null) {
    throw new Error("checkPage() was given no diagram checker for a page with a mermaid fence");
  }
  const out: PageCheckProblem[] = [];
  for (const fence of fences) {
    for (const problem of checkDiagram(fence.source).problems) {
      out.push({
        line: fence.line + problem.line - 1,
        rule: DIAGRAM_RULES[problem.rule],
        message: problem.message,
      });
    }
  }
  return out;
}

const LOOKUPS: { readonly [K in ProjectReference]: "hasStatus" | "hasMilestone" | "hasPlan" } = {
  status: "hasStatus",
  milestone: "hasMilestone",
  plan: "hasPlan",
};

/**
 * Checks a parsed page: the parser's problems, then what the block specs refuse, then the Mermaid
 * fences' problems, then unknown statuses, milestones and plans on blocks, each kind in turn, then
 * links to no page or no ticket. Throws when `checkDiagram` is null and the page has a mermaid
 * fence.
 */
export function checkPage(
  page: ParsedPage,
  project: PageCheckProject | undefined,
  checkDiagram: DiagramChecker | null,
): PageCheckProblem[] {
  const out: PageCheckProblem[] = [
    ...page.problems,
    ...checkBlocks(page),
    ...diagramProblems(page, checkDiagram),
  ];
  for (const { refersTo, rule } of REFERENCES) {
    const has = project?.[LOOKUPS[refersTo]];
    if (has === undefined) continue;
    namedValues(page, (kind, value, line) => {
      if (kind === refersTo && !has(value)) {
        out.push({ line, rule, message: `${refersTo} "${value}" does not exist` });
      }
    });
  }
  if (project?.hasPage !== undefined || project?.hasTicket !== undefined) {
    for (const segment of segmentsOf(page)) {
      const baseLine = (segment.line ?? 0) + 1;
      for (const token of segment.tokens) {
        const line = baseLine + (token.lineOffset ?? 0);
        if (
          token.page !== undefined &&
          project.hasPage !== undefined &&
          !project.hasPage(token.page)
        ) {
          const named = project.pathOfName?.(token.page);
          const hint = named === undefined ? "" : `; a page of that name is at "${named}"`;
          out.push({
            line,
            rule: "unknown-page",
            message: `no page is at "${token.page}"${hint}`,
          });
        }
        if (
          token.ticket !== undefined &&
          project.hasTicket !== undefined &&
          !project.hasTicket(token.ticket)
        ) {
          out.push({
            line,
            rule: "unknown-ticket",
            message: `ticket #${token.ticket} does not exist`,
          });
        }
      }
    }
  }
  return out;
}
