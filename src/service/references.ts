import type { MilestoneRecord } from "../core/entities/milestone.ts";
import type { PlanRecord } from "../core/entities/plan.ts";
import type { StatusRecord } from "../core/entities/status.ts";
import type { TicketRecord } from "../core/entities/ticket.ts";
import { HacopaError } from "../core/errors.ts";
import type { ProjectHandle } from "./handle.ts";

export interface ReferenceNeeds {
  /** Every ticket, as a live query needs; `ticketIds` is then not looked up. */
  readonly needsTickets: boolean;
  readonly needsStatuses: boolean;
  readonly needsMilestones: boolean;
  readonly needsPlans: boolean;
  readonly ticketIds: ReadonlySet<number>;
}

/** A kind that is not needed is absent. */
export interface References {
  readonly tickets?: readonly TicketRecord[];
  /** Holds the tickets of `ticketIds` that exist, and may hold others. */
  readonly ticketsById?: ReadonlyMap<number, TicketRecord>;
  readonly statuses?: readonly StatusRecord[];
  readonly milestones?: readonly MilestoneRecord[];
  readonly plans?: readonly PlanRecord[];
}

/** Threshold above which a single `listTickets()` beats per-id lookups. */
const TICKET_LOOKUP_LIMIT = 20;

async function ticketsWithIds(
  project: ProjectHandle,
  ids: ReadonlySet<number>,
): Promise<Map<number, TicketRecord>> {
  const { getTicket, listTickets } = await import("./tickets.ts");
  if (ids.size > TICKET_LOOKUP_LIMIT) {
    return new Map((await listTickets(project)).map((ticket) => [ticket.id, ticket]));
  }
  const found = new Map<number, TicketRecord>();
  for (const id of ids) {
    try {
      found.set(id, await getTicket(project, id));
    } catch (error) {
      if (!(error instanceof HacopaError && error.code === "not-found")) throw error;
    }
  }
  return found;
}

/** Each service loads with `import()`, so a text that refers to nothing loads none. */
export async function loadReferences(
  project: ProjectHandle,
  needs: ReferenceNeeds,
): Promise<References> {
  return {
    ...(needs.needsTickets
      ? { tickets: await (await import("./tickets.ts")).listTickets(project) }
      : needs.ticketIds.size > 0
        ? { ticketsById: await ticketsWithIds(project, needs.ticketIds) }
        : {}),
    ...(needs.needsStatuses
      ? { statuses: await (await import("./statuses.ts")).listStatuses(project) }
      : {}),
    ...(needs.needsMilestones
      ? { milestones: await (await import("./milestones.ts")).listMilestones(project) }
      : {}),
    ...(needs.needsPlans ? { plans: await (await import("./plans.ts")).listPlans(project) } : {}),
  };
}
