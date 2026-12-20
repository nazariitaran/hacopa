import type { PageSummary } from "../core/entities/page.ts";
import { HacopaError } from "../core/errors.ts";
import { mermaidFences } from "../core/markdown/diagram/fences.ts";
import {
  checkPage,
  type PageCheckRule,
  pageCheckProject,
  pageReferences,
} from "../core/markdown/page-check.ts";
import { parsePage } from "../core/markdown/segments.ts";
import { getPage, listPages, readAllPages } from "../service/pages.ts";
import { usageError } from "./args.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

export type ReportedProblem = {
  readonly page: string | null;
  readonly line: number;
  readonly rule: PageCheckRule;
  readonly message: string;
};

/** Reject giving both `<name>` and `--body` before the project opens or stdin is read. */
export function checkPageCheck(line: CallLine): void {
  if (line.optionalArg("ref") !== undefined && line.string("body") !== undefined) {
    throw usageError('give either <ref> or "--body", not both', ["page", "check"], {
      flag: "--body",
    });
  }
}

/** Threshold above which a single `listTickets()` beats per-id lookups. */
const TICKET_LOOKUP_LIMIT = 20;

export async function pageCheck(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const ref = call.optionalArg("ref");
  const body = call.string("body");

  let targets: readonly { readonly name: string | null; readonly body: string | null }[];
  let allPages: readonly PageSummary[] | undefined;

  if (body !== undefined) {
    targets = [{ name: null, body }];
  } else if (ref !== undefined) {
    const { refId } = await import("./refs.ts");
    const page = await getPage(project, await refId(project, "page", ref));
    targets = [{ name: page.name, body: page.body }];
  } else {
    const includeArchived = call.boolean("include-archived");
    const all = await readAllPages(project, includeArchived);
    // A link to an archived page is no broken link, so only a list that holds them resolves links.
    if (includeArchived) allPages = all;
    targets = all.map((page) => ({ name: page.name, body: page.body }));
  }

  const parsed = targets.map((target) => ({
    name: target.name,
    raw: target.body ?? "",
    page: parsePage(target.body ?? "", { inlines: "wiki-links" }),
  }));

  let needStatuses = false;
  let needMilestones = false;
  let needPlans = false;
  let needPages = false;
  const ticketIds = new Set<number>();
  for (const entry of parsed) {
    const hasWiki = entry.raw.includes("[[");
    const hasBlock = entry.raw.includes("::");
    if (!hasWiki && !hasBlock) continue;
    const refs = pageReferences(entry.page, hasWiki);
    if (refs.hasStatus) needStatuses = true;
    if (refs.hasMilestone) needMilestones = true;
    if (refs.hasPlan) needPlans = true;
    if (refs.hasPageLink) needPages = true;
    for (const id of refs.ticketIds) ticketIds.add(id);
  }

  const statuses = needStatuses
    ? await (await import("../service/statuses.ts")).listStatuses(project)
    : undefined;
  const milestones = needMilestones
    ? await (await import("../service/milestones.ts")).listMilestones(project)
    : undefined;
  const plans = needPlans
    ? await (await import("../service/plans.ts")).listPlans(project)
    : undefined;
  const pages = needPages ? (allPages ?? (await listPages(project, undefined, true))) : undefined;
  let tickets: readonly (number | { readonly id: number })[] | undefined;
  if (ticketIds.size > 0) {
    const ticketService = await import("../service/tickets.ts");
    if (ticketIds.size <= TICKET_LOOKUP_LIMIT) {
      const existing: number[] = [];
      for (const id of ticketIds) {
        try {
          await ticketService.getTicket(project, id);
          existing.push(id);
        } catch (error) {
          if (!(error instanceof HacopaError && error.code === "not-found")) throw error;
        }
      }
      tickets = existing;
    } else {
      tickets = await ticketService.listTickets(project);
    }
  }

  const checkDiagram = parsed.some((entry) => mermaidFences(entry.page).length > 0)
    ? (await import("../core/markdown/diagram/check.ts")).checkDiagram
    : null;

  const index = pageCheckProject({
    ...(statuses === undefined ? {} : { statuses }),
    ...(milestones === undefined ? {} : { milestones }),
    ...(plans === undefined ? {} : { plans }),
    ...(pages === undefined ? {} : { pages }),
    ...(tickets === undefined ? {} : { tickets }),
  });

  const problems: ReportedProblem[] = [];
  for (const entry of parsed) {
    for (const problem of checkPage(entry.page, index, checkDiagram)) {
      problems.push({
        page: entry.name,
        line: problem.line,
        rule: problem.rule,
        message: problem.message,
      });
    }
  }

  if (problems.length > 0) {
    const first = problems[0] as ReportedProblem;
    const where = first.page === null ? `line ${first.line}` : `${first.page}:${first.line}`;
    const count = problems.length === 1 ? "1 problem" : `${problems.length} problems`;
    const message = `${count}, first at ${where} (${first.rule}): ${first.message}`;
    throw new HacopaError("validation", message, { rule: "page-problems", problems });
  }

  const checked = targets.length;
  const text =
    body !== undefined
      ? "checked 1 body; no problems"
      : ref !== undefined
        ? `checked page ${targets[0]?.name}; no problems`
        : `checked ${checked} ${checked === 1 ? "page" : "pages"}; no problems`;
  return { value: { pages: checked, problems: [] }, text };
}
