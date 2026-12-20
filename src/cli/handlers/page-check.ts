import type { PageSummary } from "../../core/entities/page.ts";
import { HacopaError } from "../../core/errors.ts";
import { mermaidFences } from "../../core/markdown/diagram/fences.ts";
import {
  checkPage,
  type PageCheckRule,
  pageCheckProject,
  pageReferences,
} from "../../core/markdown/page-check.ts";
import { parsePage } from "../../core/markdown/segments.ts";
import { getPage, listPages, readAllPages } from "../../service/pages.ts";
import { loadReferences } from "../../service/references.ts";
import { usageError } from "../args.ts";
import { counted } from "../output.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

export type ReportedProblem = {
  readonly page: string | null;
  readonly line: number;
  readonly rule: PageCheckRule;
  readonly message: string;
};

export function checkPageCheck(line: CallLine): void {
  if (line.optionalArg("ref") !== undefined && line.string("body") !== undefined) {
    throw usageError('give either <ref> or "--body", not both', line.commandPath, {
      flag: "--body",
    });
  }
}

export async function pageCheck(call: Call): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const ref = call.optionalArg("ref");
  const body = call.string("body");

  let targets: readonly { readonly name: string | null; readonly body: string | null }[];
  let allPages: readonly PageSummary[] | undefined;

  if (body !== undefined) {
    targets = [{ name: null, body }];
  } else if (ref !== undefined) {
    const { refId } = await import("../refs.ts");
    const page = await getPage(project, await refId(project, "page", ref));
    targets = [{ name: page.name, body: page.body }];
  } else {
    const includeArchived = call.boolean("include-archived");
    const all = await readAllPages(project, { includeArchived });
    // A link to an archived page is no broken link, so only a list that holds them resolves links.
    if (includeArchived) allPages = all;
    targets = all.map((page) => ({ name: page.name, body: page.body }));
  }

  const parsed = targets.map((target) => ({
    name: target.name,
    raw: target.body ?? "",
    page: parsePage(target.body ?? "", { inlines: "wiki-links" }),
  }));

  let needsStatuses = false;
  let needsMilestones = false;
  let needsPlans = false;
  let needsPages = false;
  const ticketIds = new Set<number>();
  for (const entry of parsed) {
    const hasWiki = entry.raw.includes("[[");
    const hasBlock = entry.raw.includes("::");
    if (!hasWiki && !hasBlock) continue;
    const refs = pageReferences(entry.page, hasWiki);
    if (refs.hasStatus) needsStatuses = true;
    if (refs.hasMilestone) needsMilestones = true;
    if (refs.hasPlan) needsPlans = true;
    if (refs.hasPageLink) needsPages = true;
    for (const id of refs.ticketIds) ticketIds.add(id);
  }

  const { ticketsById, ...named } = await loadReferences(project, {
    needsTickets: false,
    needsStatuses,
    needsMilestones,
    needsPlans,
    ticketIds,
  });
  const pages = needsPages
    ? (allPages ?? (await listPages(project, { includeArchived: true })))
    : undefined;

  const checkDiagram = parsed.some((entry) => mermaidFences(entry.page).length > 0)
    ? (await import("../../core/markdown/diagram/check.ts")).checkDiagram
    : null;

  const index = pageCheckProject({
    ...named,
    ...(pages === undefined ? {} : { pages }),
    ...(ticketsById === undefined ? {} : { tickets: [...ticketsById.keys()] }),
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
    const message = `${counted(problems.length, "problem")}, first at ${where} (${first.rule}): ${first.message}`;
    throw new HacopaError("validation", message, { rule: "page-problems", problems });
  }

  const checked = targets.length;
  const text =
    body !== undefined
      ? "checked 1 body; no problems"
      : ref !== undefined
        ? `checked page ${targets[0]?.name}; no problems`
        : `checked ${counted(checked, "page")}; no problems`;
  return { value: { pages: checked, problems: [] }, text };
}
