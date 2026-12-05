import { cardLabel } from "../core/plan/geometry.ts";
import { isLaneChoice, LANE_CHOICES, LANE_KINDS, type LaneChoice } from "../core/plan/lanes.ts";
import { layoutPlan, type PlanGraph } from "../core/plan/layout.ts";
import type { PlanChange, PlanFilter, PlanRecord } from "../core/plan/record.ts";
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

function badIds(flag: string, command: string): never {
  throw usageError(`--${flag} takes ticket ids separated by commas, as in 2,3`, path(command), {
    flag: `--${flag}`,
  });
}

/** `--include` and `--exclude`: ticket ids separated by commas, as `--depends-on` takes them. */
function idsFlag(line: CallLine, flag: string, command: string): number[] | undefined {
  const value = line.string(flag);
  if (value === undefined) return undefined;
  if (value === "") return [];
  return value.split(",").map((item) => parsedId(item) ?? badIds(flag, command));
}

/** A repeatable flag of one milestone name each; `""` alone clears the list. */
function milestonesFlag(line: CallLine, flag: string, command: string): string[] | undefined {
  const names = line.strings(flag);
  if (names.length === 0) return undefined;
  if (!names.includes("")) return [...names];
  if (names.length === 1) return [];
  throw usageError(
    `--${flag} "" clears the list, so it cannot stand beside a milestone name`,
    path(command),
    { flag: `--${flag}` },
  );
}

function side(
  line: CallLine,
  ids: string,
  milestones: string,
  command: string,
): Partial<PlanFilter> | undefined {
  const tickets = idsFlag(line, ids, command);
  const names = milestonesFlag(line, milestones, command);
  if (tickets === undefined && names === undefined) return undefined;
  return {
    ...(tickets === undefined ? {} : { tickets }),
    ...(names === undefined ? {} : { milestones: names }),
  };
}

/** What the flags set; a flag left out leaves its part as it is. */
function planChange(line: CallLine, command: string): PlanChange {
  const lanes = lanesFlag(line, command);
  const description = line.string("description");
  const include = side(line, "include", "include-milestone", command);
  const exclude = side(line, "exclude", "exclude-milestone", command);
  return {
    ...(description === undefined ? {} : { description }),
    ...(lanes === undefined ? {} : { lanes }),
    ...(include === undefined ? {} : { include }),
    ...(exclude === undefined ? {} : { exclude }),
  };
}

const CHANGE_FLAGS = [
  "--description",
  "--lanes",
  "--include",
  "--exclude",
  "--include-milestone",
  "--exclude-milestone",
];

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

function filterText(filter: PlanFilter): string {
  const tickets = filter.tickets.length === 0 ? "-" : filter.tickets.map(cardLabel).join(", ");
  const milestones = filter.milestones.length === 0 ? "-" : filter.milestones.join(", ");
  return `tickets ${tickets}; milestones ${milestones}`;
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
    `include   ${filterText(plan.include)}`,
    `exclude   ${filterText(plan.exclude)}`,
    `tickets   ${plan.tickets}, ${plan.complete} complete`,
    `etag      ${plan.etag}`,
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
  const grid = planText(graph);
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
