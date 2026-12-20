import type { MilestoneRecord } from "../../entities/milestone.ts";
import type { PlanRecord } from "../../entities/plan.ts";
import type { StatusRecord } from "../../entities/status.ts";
import type { TicketRecord } from "../../entities/ticket.ts";
import { foldName } from "../../names.ts";

export interface ExportData {
  readonly tickets?: readonly TicketRecord[];
  /** Individual tickets fetched for bare `[[#id]]` links or dependencies when `tickets` is absent. */
  readonly ticketsById?: ReadonlyMap<number, TicketRecord>;
  readonly statuses?: readonly StatusRecord[];
  readonly milestones?: readonly MilestoneRecord[];
  readonly plans?: readonly PlanRecord[];
}

export interface ExportContext {
  readonly lines: readonly string[];
  readonly strayLines: ReadonlySet<number>;
  readonly tickets: readonly TicketRecord[];
  readonly ticketsById: ReadonlyMap<number, TicketRecord>;
  readonly statuses: readonly StatusRecord[];
  readonly milestones: readonly MilestoneRecord[];
  readonly plansByName: ReadonlyMap<string, PlanRecord>;
  headingLevel: number;
}

export function buildContext(
  lines: readonly string[],
  strayLines: ReadonlySet<number>,
  data: ExportData,
  initialHeadingLevel: number,
): ExportContext {
  const tickets = data.tickets ?? [];
  const ticketsById = new Map<number, TicketRecord>();
  for (const ticket of tickets) ticketsById.set(ticket.id, ticket);
  if (data.ticketsById !== undefined) {
    for (const [id, ticket] of data.ticketsById) ticketsById.set(id, ticket);
  }
  const plansByName = new Map<string, PlanRecord>();
  for (const plan of data.plans ?? []) plansByName.set(foldName(plan.name), plan);
  return {
    lines,
    strayLines,
    tickets,
    ticketsById,
    statuses: data.statuses ?? [],
    milestones: data.milestones ?? [],
    plansByName,
    headingLevel: initialHeadingLevel,
  };
}
