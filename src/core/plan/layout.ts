import type { LaneKind, PlanLane, PlanTicket } from "./lanes.ts";
import { type Readiness, readinessOf } from "./readiness.ts";
import { type PlanFilters, planMembership } from "./record.ts";

/** A card: a ticket of the plan, or an outside ticket one of them depends on directly. */
export interface PlanNode {
  readonly ticket: number;
  /** An index into the layout's lanes. */
  readonly lane: number;
  readonly step: number;
  /** The card's row inside its lane, when several cards share a lane and a step. */
  readonly slot: number;
  readonly readiness: Readiness;
  readonly outside: boolean;
}

export interface PlanProblem {
  readonly rule: "cycle" | "unknown-dependency";
  readonly ticket: number;
}

/** The layout as `plan show` gives it. Nodes are in layout order: by lane, step and slot. */
export interface PlanLayout {
  readonly lanes: readonly PlanLane[];
  readonly steps: number;
  readonly nodes: readonly PlanNode[];
  readonly problems: readonly PlanProblem[];
}

/** The layout with what the geometry, the trace, the text grid and a painter read beside it. */
export interface PlanGraph {
  readonly layout: PlanLayout;
  /** Each card's ticket, by id. */
  readonly tickets: ReadonlyMap<number, PlanTicket>;
  /** Each card's node, by ticket id, in layout order. */
  readonly nodes: ReadonlyMap<number, PlanNode>;
  /** The cards each card waits for. An outside card waits for none. */
  readonly waitsFor: ReadonlyMap<number, readonly number[]>;
  /** The cards that wait for each card, in layout order. */
  readonly waitedOnBy: ReadonlyMap<number, readonly number[]>;
  /** How many card rows each lane has, at least one. */
  readonly laneRows: readonly number[];
  /** Each lane's name as drawn. */
  readonly laneLabels: readonly string[];
  /** False when lanes are off: then no column of lane names is drawn. */
  readonly lanesShown: boolean;
}

export interface PlanInput {
  /** Every ticket the plan draws, in rank order: its own and its outside dependencies. */
  readonly tickets: readonly PlanTicket[];
  /**
   * The outside dependencies among `tickets`, each mapped to whether its own dependencies are all
   * complete. An id here that no ticket of the plan depends on is not drawn.
   */
  readonly outside: ReadonlyMap<number, boolean>;
  readonly lanes: LaneKind;
}

const NO_IDS: readonly number[] = [];

/**
 * What a plan draws, from every ticket of the project in rank order: the tickets it holds and the
 * outside tickets they depend on directly.
 */
export function planInput<T extends PlanTicket>(
  filters: PlanFilters,
  projectTickets: readonly T[],
  lanes: LaneKind,
): PlanInput & { readonly tickets: readonly T[] } {
  const holds = planMembership(filters);
  const byId = new Map(projectTickets.map((ticket) => [ticket.id, ticket]));
  const members = new Set<number>();
  for (const ticket of projectTickets) if (holds(ticket)) members.add(ticket.id);
  const outside = new Map<number, boolean>();
  for (const id of members) {
    for (const dep of byId.get(id)?.dependsOn ?? NO_IDS) {
      const ticket = byId.get(dep);
      if (members.has(dep) || outside.has(dep) || ticket === undefined) continue;
      outside.set(
        dep,
        ticket.dependsOn.every((each) => byId.get(each)?.category === "complete"),
      );
    }
  }
  return {
    tickets: projectTickets.filter((ticket) => members.has(ticket.id) || outside.has(ticket.id)),
    outside,
    lanes,
  };
}

interface Frame {
  readonly id: number;
  next: number;
  step: number;
}

/**
 * A step is a column: a card's step is one past the deepest step of the cards it waits for, so an
 * outside card stands in the first step. Inside a lane and a step, cards keep the input's order.
 */
export function layoutPlan(input: PlanInput): PlanGraph {
  const tickets = new Map<number, PlanTicket>();
  const order = new Map<number, number>();
  for (const ticket of input.tickets) {
    if (tickets.has(ticket.id)) continue;
    order.set(ticket.id, order.size);
    tickets.set(ticket.id, ticket);
  }

  const dependedOn = new Set<number>();
  for (const ticket of tickets.values()) {
    if (input.outside.has(ticket.id)) continue;
    for (const dep of ticket.dependsOn) dependedOn.add(dep);
  }
  const isOutside = (id: number) => input.outside.has(id);
  for (const id of [...tickets.keys()]) {
    if (isOutside(id) && !dependedOn.has(id)) tickets.delete(id);
  }

  const problems: PlanProblem[] = [];
  const reported = new Set<string>();
  const report = (rule: PlanProblem["rule"], ticket: number) => {
    const key = `${rule}:${ticket}`;
    if (reported.has(key)) return;
    reported.add(key);
    problems.push({ rule, ticket });
  };

  const waitsFor = new Map<number, readonly number[]>();
  for (const ticket of tickets.values()) {
    if (isOutside(ticket.id)) {
      waitsFor.set(ticket.id, NO_IDS);
      continue;
    }
    const drawn: number[] = [];
    for (const dep of ticket.dependsOn) {
      if (tickets.has(dep)) drawn.push(dep);
      else report("unknown-dependency", ticket.id);
    }
    waitsFor.set(ticket.id, drawn);
  }

  // Depth first without recursion, so a long chain cannot overflow the stack. A dependency met
  // again on the current path closes a cycle: it is reported and counts as the first step.
  const steps = new Map<number, number>();
  const onPath = new Set<number>();
  for (const root of tickets.keys()) {
    if (steps.has(root)) continue;
    const stack: Frame[] = [{ id: root, next: 0, step: 0 }];
    onPath.add(root);
    while (stack.length > 0) {
      const frame = stack[stack.length - 1] as Frame;
      const deps = waitsFor.get(frame.id) ?? NO_IDS;
      if (frame.next < deps.length) {
        const dep = deps[frame.next++] as number;
        const known = steps.get(dep);
        if (known !== undefined) {
          frame.step = Math.max(frame.step, known + 1);
        } else if (onPath.has(dep)) {
          report("cycle", dep);
          frame.step = Math.max(frame.step, 1);
        } else {
          onPath.add(dep);
          stack.push({ id: dep, next: 0, step: 0 });
        }
        continue;
      }
      stack.pop();
      onPath.delete(frame.id);
      steps.set(frame.id, frame.step);
      const parent = stack[stack.length - 1];
      if (parent !== undefined) parent.step = Math.max(parent.step, frame.step + 1);
    }
  }

  const laneIndex = new Map<string | null, number>();
  const found: PlanLane[] = [];
  const laneKeyOf = new Map<number, string | null>();
  for (const ticket of tickets.values()) {
    const lane = input.lanes.laneOf(ticket);
    laneKeyOf.set(ticket.id, lane.key);
    if (laneIndex.has(lane.key)) continue;
    laneIndex.set(lane.key, found.length);
    found.push(lane);
  }
  const lanes = found
    .map((lane, index) => ({ lane, index }))
    .sort((a, b) => input.lanes.compare(a.lane, b.lane) || a.index - b.index)
    .map(({ lane }) => lane);
  if (lanes.length === 0 && !input.lanes.drawsLanes) lanes.push({ key: null, name: null });
  for (const [index, lane] of lanes.entries()) laneIndex.set(lane.key, index);

  const readiness = (ticket: PlanTicket): Readiness => {
    const outside = input.outside.get(ticket.id);
    if (outside !== undefined) return readinessOf(ticket.category, outside);
    const complete = (waitsFor.get(ticket.id) ?? NO_IDS).every(
      (dep) => tickets.get(dep)?.category === "complete",
    );
    return readinessOf(ticket.category, complete);
  };

  const placed = [...tickets.values()]
    .map((ticket) => ({
      ticket,
      lane: laneIndex.get(laneKeyOf.get(ticket.id) ?? null) ?? 0,
      step: steps.get(ticket.id) ?? 0,
      order: order.get(ticket.id) ?? 0,
    }))
    .sort((a, b) => a.lane - b.lane || a.step - b.step || a.order - b.order);

  const laneRows = lanes.map(() => 1);
  const nodes: PlanNode[] = [];
  let stepCount = 0;
  let lastLane = -1;
  let lastStep = -1;
  let slot = 0;
  for (const { ticket, lane, step } of placed) {
    slot = lane === lastLane && step === lastStep ? slot + 1 : 0;
    lastLane = lane;
    lastStep = step;
    laneRows[lane] = Math.max(laneRows[lane] ?? 1, slot + 1);
    stepCount = Math.max(stepCount, step + 1);
    nodes.push({
      ticket: ticket.id,
      lane,
      step,
      slot,
      readiness: readiness(ticket),
      outside: isOutside(ticket.id),
    });
  }

  const nodeMap = new Map(nodes.map((node) => [node.ticket, node]));
  const waitedOnBy = new Map<number, number[]>();
  for (const node of nodes) {
    for (const dep of waitsFor.get(node.ticket) ?? NO_IDS) {
      const list = waitedOnBy.get(dep);
      if (list === undefined) waitedOnBy.set(dep, [node.ticket]);
      else list.push(node.ticket);
    }
  }

  return {
    layout: { lanes, steps: stepCount, nodes, problems },
    tickets,
    nodes: nodeMap,
    waitsFor,
    waitedOnBy,
    laneRows,
    laneLabels: lanes.map((lane) => lane.name ?? input.lanes.blankLabel),
    lanesShown: input.lanes.drawsLanes,
  };
}
