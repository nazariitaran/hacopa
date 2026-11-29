import type { OpenKind } from "../core/open-target.ts";
import { addressedPlan } from "../core/plan/record.ts";
import { getMilestone } from "../service/milestones.ts";
import { getPage } from "../service/pages.ts";
import { listPlans } from "../service/plans.ts";
import { getTicket } from "../service/tickets.ts";
import type { Call, CommandOutput } from "./registry.ts";
import { parsedId } from "./tickets.ts";

async function opened(call: Call, kind: OpenKind): Promise<{ id: number; name: string }> {
  const project = call.resolvedProject();
  switch (kind) {
    case "ticket": {
      const ticket = await getTicket(project, parsedId(call.arg("id")) ?? 0);
      return { id: ticket.id, name: ticket.title };
    }
    case "page":
      return getPage(project, call.arg("name"));
    case "plan":
      return addressedPlan(await listPlans(project), call.arg("name"));
    case "milestone":
      return getMilestone(project, call.arg("name"));
  }
}

/**
 * An open command run without a terminal, as by an agent: it checks that the thing exists, so the
 * line can be handed to the user to run in a terminal.
 */
export async function openCheck(call: Call, kind: OpenKind): Promise<CommandOutput> {
  const { id, name } = await opened(call, kind);
  const what = kind === "ticket" ? `ticket #${id}` : `${kind} "${name}"`;
  return {
    value: { kind, id, name },
    text: `run it in a terminal to open ${what} in the TUI`,
  };
}
