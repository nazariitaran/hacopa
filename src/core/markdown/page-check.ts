import { foldName } from "../names.ts";
import { type BlockRule, checkBlocks } from "./block-check.ts";
import { blockSpec } from "./block-specs.ts";
import { type ParsedPage, type ProblemRule, segmentsOf, walk } from "./segments.ts";

/** Project-aware rules checked after the parser and the block specs. */
export type ProjectRule =
  | "unknown-status"
  | "unknown-milestone"
  | "unknown-page"
  | "unknown-ticket";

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
  "misplaced-block",
  "unknown-status",
  "unknown-milestone",
  "unknown-page",
  "unknown-ticket",
] as const satisfies readonly (ProblemRule | BlockRule | ProjectRule)[];

export type PageCheckRule = (typeof PAGE_CHECK_RULES)[number];

export interface PageCheckProblem {
  /** 1-based page line. */
  readonly line: number;
  readonly rule: PageCheckRule;
  readonly message: string;
}

/** What `checkPage()` asks the project when checking statuses, milestones and links. */
export interface PageCheckProject {
  hasStatus?(name: string): boolean;
  hasMilestone?(name: string): boolean;
  hasPage?(name: string): boolean;
  hasTicket?(id: number): boolean;
}

export interface PageCheckProjectInput {
  readonly statuses?: readonly (string | { readonly name: string })[];
  readonly milestones?: readonly (string | { readonly name: string })[];
  readonly pages?: readonly (string | { readonly name: string })[];
  readonly tickets?: readonly (number | { readonly id: number })[];
}

function foldedNames(items: readonly (string | { readonly name: string })[]): ReadonlySet<string> {
  const set = new Set<string>();
  for (const item of items) set.add(foldName(typeof item === "string" ? item : item.name));
  return set;
}

/** Builds a reusable project index for `checkPage()`, matching names ignoring case. */
export function pageCheckProject(input: PageCheckProjectInput): PageCheckProject {
  const statuses = input.statuses === undefined ? undefined : foldedNames(input.statuses);
  const milestones = input.milestones === undefined ? undefined : foldedNames(input.milestones);
  const pages = input.pages === undefined ? undefined : foldedNames(input.pages);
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
    ...(pages === undefined ? {} : { hasPage: (name: string) => pages.has(foldName(name)) }),
    ...(tickets === undefined ? {} : { hasTicket: (id: number) => tickets.has(id) }),
  };
}

/** What project data a parsed page's blocks and links refer to, so callers can load only what is needed. */
export interface PageReferences {
  readonly hasStatus: boolean;
  readonly hasMilestone: boolean;
  readonly hasPageLink: boolean;
  readonly ticketIds: ReadonlySet<number>;
}

/** The attributes that name a project's status or milestone, each with the rule its absence breaks. */
const NAMED_ATTRIBUTES = [
  { attribute: "status", rule: "unknown-status" },
  { attribute: "milestone", rule: "unknown-milestone" },
] as const;

function takes(block: string, attribute: string): boolean {
  return blockSpec(block)?.attributes.some((each) => each.name === attribute) === true;
}

/** Scans a parsed page for status and milestone attributes and wiki links. */
export function pageReferences(page: ParsedPage, scanLinks = true): PageReferences {
  let hasStatus = false;
  let hasMilestone = false;
  let hasPageLink = false;
  const ticketIds = new Set<number>();
  walk(page.nodes, (node) => {
    if (node.kind === "markdown") return;
    if (node.attrs.status !== undefined && takes(node.name, "status")) hasStatus = true;
    if (node.attrs.milestone !== undefined && takes(node.name, "milestone")) hasMilestone = true;
  });
  if (scanLinks) {
    for (const segment of segmentsOf(page)) {
      for (const token of segment.tokens) {
        if (token.page !== undefined) hasPageLink = true;
        if (token.ticket !== undefined) ticketIds.add(token.ticket);
      }
    }
  }
  return { hasStatus, hasMilestone, hasPageLink, ticketIds };
}

/**
 * Checks a parsed page: the parser's problems, then what the block specs refuse, then unknown
 * statuses and then unknown milestones on ticket blocks, then links to no page or no ticket.
 */
export function checkPage(page: ParsedPage, project?: PageCheckProject): PageCheckProblem[] {
  const out: PageCheckProblem[] = [...page.problems, ...checkBlocks(page)];
  for (const { attribute, rule } of NAMED_ATTRIBUTES) {
    const has = attribute === "status" ? project?.hasStatus : project?.hasMilestone;
    if (has === undefined) continue;
    walk(page.nodes, (node) => {
      if (node.kind === "markdown") return;
      const name = node.attrs[attribute];
      if (name !== undefined && takes(node.name, attribute) && !has(name)) {
        out.push({
          line: node.line + 1,
          rule,
          message: `${attribute} "${name}" does not exist`,
        });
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
          out.push({
            line,
            rule: "unknown-page",
            message: `page "${token.page}" does not exist`,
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
