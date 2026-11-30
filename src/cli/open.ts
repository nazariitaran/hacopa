import {
  type OpenCandidate,
  type OpenKind,
  openTarget,
  pagePath,
  resolveOpenTarget,
} from "../core/open-target.ts";
import { listMilestones } from "../service/milestones.ts";
import { listPages } from "../service/pages.ts";
import { listPlans } from "../service/plans.ts";
import type { ProjectHandle } from "../service/projects.ts";
import { listTickets } from "../service/tickets.ts";
import type { Call, CommandOutput } from "./registry.ts";

async function candidates(project: ProjectHandle, kind: OpenKind): Promise<OpenCandidate[]> {
  switch (kind) {
    case "ticket":
      return (await listTickets(project)).map(({ id, title }) => ({ id, name: title }));
    case "page":
      return (await listPages(project)).map((page) => ({ id: page.id, name: pagePath(page) }));
    case "plan":
      return listPlans(project);
    case "milestone":
      return listMilestones(project);
  }
}

/**
 * An open command run without a terminal, as by an agent: it checks that the thing exists, so the
 * line can be handed to the user to run in a terminal.
 */
export async function openCheck(call: Call, kind: OpenKind): Promise<CommandOutput> {
  const project = call.resolvedProject();
  const target = openTarget(kind, call.arg("ref"));
  const { id, name } = resolveOpenTarget(target, await candidates(project, kind));
  const what = kind === "ticket" ? `ticket #${id}` : `${kind} "${name}"`;
  return {
    value: { kind, id, name },
    text: `run it in a terminal to open ${what} in the TUI`,
  };
}
