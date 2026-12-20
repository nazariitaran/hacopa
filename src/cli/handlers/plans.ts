import type { PlanChange, PlanRecord } from "../../core/entities/plan.ts";
import { referencesText } from "../../core/plan/filter.ts";
import { cardLabel } from "../../core/plan/geometry.ts";
import { isLaneChoice, LANE_CHOICES, LANE_KINDS, type LaneChoice } from "../../core/plan/lanes.ts";
import { layoutPlan, type PlanGraph } from "../../core/plan/layout.ts";
import { planText } from "../../core/plan/text.ts";
import { type PlanTrace, traceOf } from "../../core/plan/trace.ts";
import {
  createPlan,
  deletePlan,
  getPlan,
  listPlans,
  renamePlan,
  updatePlan,
} from "../../service/plans.ts";
import { getTicket } from "../../service/tickets.ts";
import { usageError } from "../args.ts";
import { columns, counted } from "../output.ts";
import { idArg, refId } from "../refs.ts";
import type { Call, CallLine, CommandOutput } from "../registry.ts";

function lanesFlag(line: CallLine): LaneChoice | undefined {
  const lanes = line.string("lanes");
  if (lanes === undefined || isLaneChoice(lanes)) return lanes;
  throw usageError(`--lanes takes one of ${LANE_CHOICES.join(", ")}`, line.commandPath, {
    flag: "--lanes",
  });
}

function planChange(line: CallLine): PlanChange {
  const lanes = lanesFlag(line);
  const description = line.string("description");
  const filter = line.string("filter");
  return {
    ...(description === undefined ? {} : { description }),
    ...(lanes === undefined ? {} : { lanes }),
    ...(filter === undefined ? {} : { filter }),
  };
}

const CHANGE_FLAGS = ["--description", "--lanes", "--filter"];

export function checkPlanCreate(line: CallLine): void {
  planChange(line);
}

export function checkPlanId(line: CallLine): void {
  idArg(line, "plan");
}

export function checkPlanUpdate(line: CallLine): void {
  idArg(line, "plan");
  if (Object.keys(planChange(line)).length === 0) {
    throw usageError(
      `the update names nothing to change: give at least one of ${CHANGE_FLAGS.join(", ")}`,
      line.commandPath,
      { flags: CHANGE_FLAGS },
    );
  }
}

function ticketArg(line: CallLine): number {
  return idArg(line, "ticket", "ticket id");
}

export function checkPlanTrace(line: CallLine): void {
  ticketArg(line);
}

/** The filter's lines, each after the first indented under the first. */
function filterLines(filter: string | null): string {
  return filter === null ? "none: every ticket" : filter.trim().split("\n").join("\n          ");
}

function progress(plan: PlanRecord): string {
  return `${plan.complete}/${plan.tickets}`;
}

function planListText(plans: readonly PlanRecord[]): string {
  if (plans.length === 0) return "no plans";
  return columns(plans.map((plan) => [plan.id, plan.name, plan.lanes, progress(plan)]));
}

function planRecordText(plan: PlanRecord): string {
  const fields = [
    `plan      ${plan.name}`,
    `id        ${plan.id}`,
    `lanes     ${plan.lanes}`,
    `filter    ${filterLines(plan.filter)}`,
    `tickets   ${plan.tickets}, ${plan.complete} complete`,
    `etag      ${plan.etag}`,
    ...(plan.missing.length === 0 ? [] : [`missing   ${referencesText(plan.missing)}`]),
  ].join("\n");
  return plan.description === null ? fields : `${fields}\n\n${plan.description}`;
}

function traceText(trace: PlanTrace, graph: PlanGraph): string {
  const ids = (list: readonly number[]) =>
    list.length === 0 ? "none" : list.map(cardLabel).join(", ");
  return [
    `${cardLabel(trace.origin)} depends on ${ids(trace.needs)}`,
    `${cardLabel(trace.origin)} blocks ${ids(trace.unblocks)}`,
    "",
    planText(graph, trace),
  ].join("\n");
}

async function shownGraph(call: Call): Promise<{ plan: PlanRecord; graph: PlanGraph }> {
  const project = call.resolvedProject();
  const contents = await getPlan(project, await refId(project, "plan", call.arg("ref")));
  const graph = layoutPlan({
    tickets: contents.tickets,
    outside: contents.outside,
    lanes: LANE_KINDS[contents.plan.lanes],
  });
  return { plan: contents.plan, graph };
}

export async function planList(call: Call): Promise<CommandOutput> {
  const plans = await listPlans(call.resolvedProject());
  return { value: plans, text: planListText(plans) };
}

export async function planCreate(call: Call): Promise<CommandOutput> {
  const plan = await createPlan(call.resolvedProject(), {
    name: call.arg("name"),
    ...planChange(call),
  });
  return {
    value: plan,
    text: `created plan ${plan.id}: ${plan.name}, holding ${counted(plan.tickets, "ticket")}`,
  };
}

export async function planUpdate(call: Call): Promise<CommandOutput> {
  const plan = await updatePlan(
    call.resolvedProject(),
    idArg(call, "plan"),
    planChange(call),
    call.string("if-match"),
  );
  return { value: plan, text: planRecordText(plan) };
}

export async function planRename(call: Call): Promise<CommandOutput> {
  const rename = await renamePlan(
    call.resolvedProject(),
    idArg(call, "plan"),
    call.arg("new name"),
    call.string("if-match"),
  );
  const text =
    rename.previousName === rename.plan.name
      ? `plan ${rename.plan.name} already has that name: no change`
      : `renamed plan ${rename.previousName} to ${rename.plan.name}`;
  return { value: rename, text };
}

export async function planDelete(call: Call): Promise<CommandOutput> {
  const deletion = await deletePlan(call.resolvedProject(), idArg(call, "plan"));
  return { value: deletion, text: `deleted plan ${deletion.deleted.name}` };
}

/**
 * A ticket the plan does not draw is `not-in-plan`, unless no ticket has that id: then the ticket
 * the command addresses does not exist, as for `ticket show`.
 */
export async function planTrace(call: Call): Promise<CommandOutput> {
  const id = ticketArg(call);
  const { graph } = await shownGraph(call);
  let trace: PlanTrace;
  try {
    trace = traceOf(graph, id);
  } catch (error) {
    await getTicket(call.resolvedProject(), id);
    throw error;
  }
  return { value: trace, text: traceText(trace, graph) };
}
