import { missingText, referencesText } from "../core/plan/filter.ts";
import { cardLabel } from "../core/plan/geometry.ts";
import { isLaneChoice, LANE_CHOICES, LANE_KINDS, type LaneChoice } from "../core/plan/lanes.ts";
import { layoutPlan, type PlanGraph } from "../core/plan/layout.ts";
import type { PlanChange, PlanRecord } from "../core/plan/record.ts";
import { planText } from "../core/plan/text.ts";
import { type PlanTrace, traceOf } from "../core/plan/trace.ts";
import {
  createPlan,
  deletePlan,
  getPlan,
  listPlans,
  renamePlan,
  updatePlan,
} from "../service/plans.ts";
import { getTicket } from "../service/tickets.ts";
import { usageError } from "./args.ts";
import { idArg, parsedId, refId } from "./refs.ts";
import type { Call, CallLine, CommandOutput } from "./registry.ts";

function path(command: string): string[] {
  return command.split(" ");
}

function lanesFlag(line: CallLine, command: string): LaneChoice | undefined {
  const lanes = line.string("lanes");
  if (lanes === undefined || isLaneChoice(lanes)) return lanes;
  throw usageError(`--lanes takes one of ${LANE_CHOICES.join(", ")}`, path(command), {
    flag: "--lanes",
  });
}

/** What the flags set; a flag left out leaves its part as it is. */
function planChange(line: CallLine, command: string): PlanChange {
  const lanes = lanesFlag(line, command);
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
  planChange(line, "plan create");
}

export function checkPlanId(line: CallLine, command: string): void {
  idArg(line, command, "plan");
}

export function checkPlanUpdate(line: CallLine): void {
  idArg(line, "plan update", "plan");
  if (Object.keys(planChange(line, "plan update")).length === 0) {
    throw usageError(
      `the update names nothing to change: give at least one of ${CHANGE_FLAGS.join(", ")}`,
      path("plan update"),
      { flags: CHANGE_FLAGS },
    );
  }
}

function ticketArg(line: CallLine): number {
  const id = parsedId(line.arg("ticket id"));
  if (id === undefined) {
    throw usageError("<ticket id> is a ticket id, a positive whole number", path("plan trace"), {
      argument: "ticket id",
    });
  }
  return id;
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

/** One line per plan by name: id, name, lanes, then complete over all its tickets. */
export function planListText(plans: readonly PlanRecord[]): string {
  if (plans.length === 0) return "no plans";
  const idWidth = Math.max(...plans.map((plan) => String(plan.id).length));
  const nameWidth = Math.max(...plans.map((plan) => plan.name.length));
  const lanesWidth = Math.max(...plans.map((plan) => plan.lanes.length));
  return plans
    .map((plan) =>
      [
        String(plan.id).padStart(idWidth),
        plan.name.padEnd(nameWidth),
        plan.lanes.padEnd(lanesWidth),
        progress(plan),
      ].join("  "),
    )
    .join("\n");
}

/** The fields one per line, then the description as written. */
export function planRecordText(plan: PlanRecord): string {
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

export async function planShow(call: Call): Promise<CommandOutput> {
  const { plan, graph } = await shownGraph(call);
  const missing = missingText(plan.missing);
  const grid = missing === "" ? planText(graph) : `${missing}\n\n${planText(graph)}`;
  const text = plan.description === null ? grid : `${grid.trimEnd()}\n\n${plan.description}`;
  return { value: { ...plan, layout: graph.layout }, text };
}

export async function planCreate(call: Call): Promise<CommandOutput> {
  const plan = await createPlan(call.resolvedProject(), {
    name: call.arg("name"),
    ...planChange(call, "plan create"),
  });
  const held = plan.tickets === 1 ? "1 ticket" : `${plan.tickets} tickets`;
  return { value: plan, text: `created plan ${plan.id}: ${plan.name}, holding ${held}` };
}

export async function planUpdate(call: Call): Promise<CommandOutput> {
  const plan = await updatePlan(
    call.resolvedProject(),
    idArg(call, "plan update", "plan"),
    planChange(call, "plan update"),
    call.string("if-match"),
  );
  return { value: plan, text: planRecordText(plan) };
}

export async function planRename(call: Call): Promise<CommandOutput> {
  const rename = await renamePlan(
    call.resolvedProject(),
    idArg(call, "plan rename", "plan"),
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
  const deletion = await deletePlan(call.resolvedProject(), idArg(call, "plan delete", "plan"));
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
