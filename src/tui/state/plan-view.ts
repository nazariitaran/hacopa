import type { MilestoneRecord } from "../../core/milestone.ts";
import {
  type CellGeometry,
  cardAt,
  cellGeometry,
  DENSITIES,
  type Density,
  type Direction,
  fitDensity,
  neighbourOf,
} from "../../core/plan/geometry.ts";
import { LANE_KINDS, type LaneChoice } from "../../core/plan/lanes.ts";
import { layoutPlan, type PlanGraph, planInput } from "../../core/plan/layout.ts";
import {
  type PlanChange,
  type PlanFilters,
  type PlanRecord,
  planMembership,
} from "../../core/plan/record.ts";
import { type PlanRoutes, routeEdges } from "../../core/plan/routing.ts";
import { type PlanTrace, traceOf } from "../../core/plan/trace.ts";
import type { TicketRecord } from "../../core/ticket.ts";

// The plan view's state and its pure moves. The layout, the geometry and the routes are kept per
// input object, so a move or a trace lays out and routes nothing; a paint draws only the edges in
// its view.

/** What a plan screen shows of its plan; it lasts while the screen is open. */
export interface PlanViewState {
  /** The selected card, or null when nothing is selected; a selected one gone from the plan hands its place to the first card. */
  readonly selected: number | null;
  /** Whether the selected card is traced. */
  readonly traced: boolean;
  /** Null for the densest one at which the plan fits the view. */
  readonly density: Density | null;
  /** The plan cell drawn in the canvas's top-left corner, right of the lane names. */
  readonly left: number;
  readonly top: number;
  /** The wheel's pan not yet a whole cell. */
  readonly wheelX: number;
  readonly wheelY: number;
  /** The canvas's size as last drawn; null before the first draw. */
  readonly size: ViewSize | null;
}

export interface ViewSize {
  readonly width: number;
  readonly height: number;
}

/** What a plan view lays out: a stored plan, or the plan of a milestone that nothing stores. */
export type PlanShape = PlanFilters & { readonly lanes: LaneChoice };

const graphs = new WeakMap<readonly TicketRecord[], WeakMap<PlanShape, PlanGraph>>();
const milestonePlans = new WeakMap<MilestoneRecord, PlanShape>();
const geometries = new WeakMap<PlanGraph, Map<Density, CellGeometry>>();
const fits = new WeakMap<PlanGraph, Map<string, Density>>();
const routes = new WeakMap<CellGeometry, PlanRoutes>();
const traces = new WeakMap<PlanGraph, Map<number, PlanTrace>>();

/** The plan of the milestone's tickets, one object per milestone record so its layout is kept. */
export function milestonePlan(milestone: MilestoneRecord): PlanShape {
  let plan = milestonePlans.get(milestone);
  if (plan === undefined) {
    plan = {
      include: { tickets: [], milestones: [milestone.name] },
      exclude: { tickets: [], milestones: [] },
      lanes: "none",
    };
    milestonePlans.set(milestone, plan);
  }
  return plan;
}

/** The plan laid out over the project's tickets in rank order, once per tickets and plan object. */
export function planGraphOf(tickets: readonly TicketRecord[], plan: PlanShape): PlanGraph {
  let byPlan = graphs.get(tickets);
  if (byPlan === undefined) {
    byPlan = new WeakMap();
    graphs.set(tickets, byPlan);
  }
  let graph = byPlan.get(plan);
  if (graph === undefined) {
    graph = layoutPlan(planInput(plan, tickets, LANE_KINDS[plan.lanes]));
    byPlan.set(plan, graph);
  }
  return graph;
}

export function geometryOf(graph: PlanGraph, density: Density): CellGeometry {
  let byDensity = geometries.get(graph);
  if (byDensity === undefined) {
    byDensity = new Map();
    geometries.set(graph, byDensity);
  }
  let geometry = byDensity.get(density);
  if (geometry === undefined) {
    geometry = cellGeometry(graph, density);
    byDensity.set(density, geometry);
  }
  return geometry;
}

/** The edges routed once per layout and density. */
export function routesOf(geometry: CellGeometry, graph: PlanGraph): PlanRoutes {
  let routed = routes.get(geometry);
  if (routed === undefined) {
    routed = routeEdges(graph, geometry);
    routes.set(geometry, routed);
  }
  return routed;
}

function fittingDensity(graph: PlanGraph, size: ViewSize): Density {
  let bySize = fits.get(graph);
  if (bySize === undefined) {
    bySize = new Map();
    fits.set(graph, bySize);
  }
  const key = `${size.width}x${size.height}`;
  let density = bySize.get(key);
  if (density === undefined) {
    density = fitDensity(graph, size.width, size.height, geometryOf);
    bySize.set(key, density);
  }
  return density;
}

/** The view's density at that size: the one it was given, else the densest that fits down to compact. */
export function densityOf(graph: PlanGraph, view: PlanViewState, size = view.size): Density {
  if (view.density !== null) return view.density;
  return size === null ? "compact" : fittingDensity(graph, size);
}

/** The card the view shows as selected: null when none is selected, else its own while drawn or the first in layout order. */
export function shownCard(graph: PlanGraph, view: PlanViewState): number | null {
  if (view.selected === null) return null;
  if (graph.nodes.has(view.selected)) return view.selected;
  return graph.layout.nodes[0]?.ticket ?? null;
}

export function traceShown(graph: PlanGraph, view: PlanViewState): PlanTrace | null {
  const origin = view.traced ? shownCard(graph, view) : null;
  if (origin === null) return null;
  let byOrigin = traces.get(graph);
  if (byOrigin === undefined) {
    byOrigin = new Map();
    traces.set(graph, byOrigin);
  }
  let trace = byOrigin.get(origin);
  if (trace === undefined) {
    trace = traceOf(graph, origin);
    byOrigin.set(origin, trace);
  }
  return trace;
}

/** A new view: nothing selected or traced, at the density that fits. */
export function planViewStart(): PlanViewState {
  return {
    selected: null,
    traced: false,
    density: null,
    left: 0,
    top: 0,
    wheelX: 0,
    wheelY: 0,
    size: null,
  };
}

/** The pan kept inside the plan at that size: none past its right or bottom edge. */
export function clampedPan(
  geometry: CellGeometry,
  view: Pick<PlanViewState, "left" | "top">,
  size: ViewSize,
): { readonly left: number; readonly top: number } {
  const clamp = (value: number, max: number) => Math.max(0, Math.min(Math.max(0, max), value));
  return {
    left: clamp(Math.round(view.left), geometry.width - size.width),
    top: clamp(Math.round(view.top), geometry.height - size.height),
  };
}

/** The view with its pan clamped and, when the selected card is out of sight, centred on it. */
function revealed(graph: PlanGraph, view: PlanViewState): PlanViewState {
  const size = view.size;
  if (size === null) return view;
  const geometry = geometryOf(graph, densityOf(graph, view));
  const card = shownCard(graph, view);
  const p = card === null ? undefined : geometry.positions.get(card);
  let { left, top } = view;
  if (p !== undefined) {
    const { nodeW, nodeH, labelW } = geometry;
    const leftCue = left > 0 ? 1 : 0;
    const rightCue = left + size.width < geometry.width ? 1 : 0;
    if (p.x < left + labelW + leftCue || p.x + nodeW > left + size.width - rightCue) {
      left = Math.round(p.x + nodeW / 2 - (size.width + labelW) / 2);
    }
    if (p.y - 1 < top || p.y + nodeH + 1 > top + size.height) {
      top = Math.round(p.y + nodeH / 2 - size.height / 2);
    }
  }
  return { ...view, ...clampedPan(geometry, { left, top }, size) };
}

/** Selects the card and traces it, bringing it into sight. */
export function selectCard(graph: PlanGraph, view: PlanViewState, card: number): PlanViewState {
  if (!graph.nodes.has(card)) return view;
  return revealed(graph, { ...view, selected: card, traced: true });
}

/** Moves to the nearest card in that direction and traces it; selects the first card when none is selected. */
export function moveCard(
  graph: PlanGraph,
  view: PlanViewState,
  direction: Direction,
): PlanViewState {
  const from = shownCard(graph, view);
  if (from === null) {
    const first = graph.layout.nodes[0]?.ticket;
    return first === undefined ? view : selectCard(graph, view, first);
  }
  const geometry = geometryOf(graph, densityOf(graph, view));
  return selectCard(graph, view, neighbourOf(geometry, from, direction) ?? from);
}

export function clearTrace(view: PlanViewState): PlanViewState {
  return view.traced || view.selected !== null ? { ...view, selected: null, traced: false } : view;
}

/** One density denser for 1, one less dense for -1; null at that end. */
export function zoomed(graph: PlanGraph, view: PlanViewState, step: 1 | -1): PlanViewState | null {
  const at = DENSITIES.indexOf(densityOf(graph, view));
  const density = DENSITIES[at + step];
  if (density === undefined) return null;
  return revealed(graph, { ...view, density });
}

export function fitted(graph: PlanGraph, view: PlanViewState): PlanViewState {
  return revealed(graph, { ...view, density: null });
}

/** Pans by whole cells. */
export function panned(
  graph: PlanGraph,
  view: PlanViewState,
  dx: number,
  dy: number,
): PlanViewState {
  const size = view.size;
  if (size === null) return view;
  const geometry = geometryOf(graph, densityOf(graph, view));
  const from = clampedPan(geometry, view, size);
  const pan = clampedPan(geometry, { left: from.left + dx, top: from.top + dy }, size);
  return pan.left === view.left && pan.top === view.top ? view : { ...view, ...pan };
}

/** The pan as drawn: the stored one, kept inside the plan as it is now laid out. */
function drawnPan(
  graph: PlanGraph,
  view: PlanViewState,
): { readonly left: number; readonly top: number } {
  if (view.size === null) return view;
  return clampedPan(geometryOf(graph, densityOf(graph, view)), view, view.size);
}

/** One shift+arrow's pan: a fifth of the view, at least 4 columns or 2 rows. */
export function panStep(size: ViewSize | null, direction: Direction): { dx: number; dy: number } {
  const width = size?.width ?? 0;
  const height = size?.height ?? 0;
  const across = Math.max(4, Math.round(width / 5));
  const down = Math.max(2, Math.round(height / 5));
  switch (direction) {
    case "left":
      return { dx: -across, dy: 0 };
    case "right":
      return { dx: across, dy: 0 };
    case "up":
      return { dx: 0, dy: -down };
    case "down":
      return { dx: 0, dy: down };
  }
}

/** What one wheel event moves, in cells: a touchpad sends many in a burst, so each is a part of one. */
export const WHEEL_COLUMNS = 2;
export const WHEEL_ROWS = 0.75;

/**
 * One wheel event: its part of a cell is summed with the ones before, and the view pans by the
 * whole cells the sum holds. `shift` turns a vertical wheel sideways.
 */
export function wheeled(
  graph: PlanGraph,
  view: PlanViewState,
  direction: Direction,
  shift: boolean,
): PlanViewState {
  const sideways = direction === "left" || direction === "right" || shift;
  const sign = direction === "down" || direction === "right" ? 1 : -1;
  const wheelX = view.wheelX + (sideways ? sign * WHEEL_COLUMNS : 0);
  const wheelY = view.wheelY + (sideways ? 0 : sign * WHEEL_ROWS);
  const dx = Math.trunc(wheelX);
  const dy = Math.trunc(wheelY);
  const moved = panned(graph, view, dx, dy);
  return { ...moved, wheelX: wheelX - dx, wheelY: wheelY - dy };
}

/**
 * The view as drawn at that size: the size kept, and the pan kept inside the plan, which a resize, a
 * smaller plan or another density can call for. The same view when neither changes.
 */
export function sized(graph: PlanGraph, view: PlanViewState, size: ViewSize): PlanViewState {
  const geometry = geometryOf(graph, densityOf(graph, view, size));
  const pan = clampedPan(geometry, view, size);
  const sameSize = view.size?.width === size.width && view.size.height === size.height;
  if (sameSize && pan.left === view.left && pan.top === view.top) return view;
  return { ...view, size: sameSize ? view.size : size, ...pan };
}

/** The card under a cell of the canvas, or null on the lane names, overflow cues or a gap. */
export function cardUnder(
  graph: PlanGraph,
  view: PlanViewState,
  x: number,
  y: number,
): number | null {
  const geometry = geometryOf(graph, densityOf(graph, view));
  if (x < geometry.labelW || y < 0) return null;
  const { left, top } = drawnPan(graph, view);
  const moreLeft = left > 0;
  const moreRight = view.size !== null && left + view.size.width < geometry.width;
  if (moreRight && view.size !== null && x === view.size.width - 1) return null;
  if (
    moreLeft &&
    (!moreRight || (view.size !== null && view.size.width >= geometry.labelW + 2)) &&
    x === geometry.labelW
  ) {
    return null;
  }
  return cardAt(geometry, x + left, y + top);
}

/**
 * The one write that takes the ticket out of the plan: its id leaves the include list, and joins the
 * exclude list only when the plan would still hold it.
 */
export function removalChange(
  plan: PlanRecord,
  ticket: Pick<TicketRecord, "id" | "milestone">,
): PlanChange {
  const included = plan.include.tickets.includes(ticket.id);
  const include = {
    ...plan.include,
    tickets: plan.include.tickets.filter((id) => id !== ticket.id),
  };
  const held = planMembership({ include, exclude: plan.exclude })(ticket);
  return {
    ...(included ? { include: { tickets: include.tickets } } : {}),
    ...(held ? { exclude: { tickets: [...plan.exclude.tickets, ticket.id] } } : {}),
  };
}

/**
 * Whether taking the ticket out would leave a plan that includes no ticket and no milestone, which
 * holds every ticket: the view refuses it.
 */
export function removesLastInclude(plan: PlanRecord, ticket: number): boolean {
  const { tickets, milestones } = plan.include;
  return milestones.length === 0 && tickets.length > 0 && tickets.every((id) => id === ticket);
}

export const LAST_INCLUDE_NOTICE =
  "cannot remove the last included ticket; edit or delete the plan";

/** The card that takes the selection when this one leaves: the next in layout order, else the one before. */
export function cardAfter(graph: PlanGraph, card: number): number | null {
  const nodes = graph.layout.nodes;
  const at = nodes.findIndex((node) => node.ticket === card);
  if (at < 0) return null;
  return nodes[at + 1]?.ticket ?? nodes[at - 1]?.ticket ?? null;
}
