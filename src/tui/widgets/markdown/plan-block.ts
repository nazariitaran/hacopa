// The plan block: a plan drawn from its cell picture at the reader's width. Pure: no OpenTUI or React.
import type { Icons } from "../../../core/icons.ts";
import { sameName } from "../../../core/names.ts";
import { type CellGeometry, DENSITIES, type Density } from "../../../core/plan/geometry.ts";
import type { PlanGraph } from "../../../core/plan/layout.ts";
import { planPicture } from "../../../core/plan/picture.ts";
import { sanitize } from "../../../core/sanitize.ts";
import { edgeCellsOf, geometryOf, planGraphOf, routesOf } from "../../state/plan-view.ts";
import { pictureLines } from "./picture-lines.ts";
import {
  type BlockView,
  cutRuns,
  type Laid,
  type PageLine,
  type RunStyle,
  runsWidth,
  type Stop,
  type ViewContext,
} from "./runs.ts";
import { wrapChars } from "./wrap.ts";

const NAME: RunStyle = { fg: "accent", bold: true };
const MUTED: RunStyle = { fg: "mutedText" };
const PROBLEM: RunStyle = { fg: "warning" };

/** The densest density whose width fits, its height not limited; else the least dense, cut. */
function fittingGeometry(
  graph: PlanGraph,
  width: number,
): { geometry: CellGeometry; cut: boolean } {
  for (let i = DENSITIES.length - 1; i >= 0; i--) {
    const geometry = geometryOf(graph, DENSITIES[i] as Density);
    if (geometry.width <= width) return { geometry, cut: false };
  }
  return { geometry: geometryOf(graph, DENSITIES[0] as Density), cut: true };
}

// The picture's lines for the last width and icons a geometry was drawn at, so laying the page out
// again for a write that leaves the plan as it was paints nothing.
const drawn = new WeakMap<CellGeometry, { width: number; icons: Icons; lines: PageLine[] }>();

function pictureOf(graph: PlanGraph, geometry: CellGeometry, width: number, icons: Icons) {
  const last = drawn.get(geometry);
  if (last !== undefined && last.width === width && last.icons === icons) return last.lines;
  const lines = pictureLines(
    planPicture({
      graph,
      geometry,
      edges: edgeCellsOf(routesOf(geometry, graph), null),
      trace: null,
      selected: null,
      icons,
      width,
      height: geometry.height,
    }),
  );
  drawn.set(geometry, { width, icons, lines });
  return lines;
}

function oneLine(text: string): string {
  return sanitize(text).replace(/[\n\t]/g, " ");
}

function line(text: string, style: RunStyle, width: number): PageLine {
  return { runs: cutRuns([{ text, style }], width, true) };
}

function problem(text: string, context: ViewContext): Laid {
  const shown = `${context.icons.warning} ${oneLine(text)}`;
  return { lines: [line(shown, PROBLEM, context.width)], stops: [] };
}

const PLAN: BlockView = {
  layout(node, context) {
    const project = context.data.project;
    if (project === undefined) {
      const source = context.sourceLine(node.line);
      return {
        lines: wrapChars(source, MUTED, context.width, undefined).map((runs) => ({ runs })),
        stops: [],
      };
    }
    const name = node.attrs.name;
    if (name === undefined) return problem(`"${node.name}" needs name=<plan>`, context);
    const plan = project.plans.find((each) => sameName(each.name, name));
    if (plan === undefined) return problem(`plan "${name}" does not exist`, context);

    const { width } = context;
    const title = line(oneLine(plan.name), NAME, width);
    const stops: Stop[] = [];
    const { openPlan } = context.data;
    // The stop covers the name only: a focused stop's cells are drawn in the selection colour, which
    // would hide the cards' colours.
    if (openPlan !== undefined) {
      const open = () => {
        openPlan(name);
      };
      stops.push({
        key: `${node.id}:plan`,
        line: 0,
        height: 1,
        from: 0,
        to: Math.max(1, runsWidth(title.runs)),
        actions: { act: open, click: open },
      });
    }

    const graph = planGraphOf(project.tickets, plan);
    if (graph.layout.nodes.length === 0) {
      return { lines: [title, line("The plan holds no tickets", MUTED, width)], stops };
    }
    const { geometry, cut } = fittingGeometry(graph, width);
    const lines = [title, ...pictureOf(graph, geometry, width, context.icons)];
    if (cut) {
      lines.push(
        line(`cut at the right edge: the plan is ${geometry.width} columns wide`, MUTED, width),
      );
    }
    return { lines, stops };
  },
};

export const PLAN_VIEWS = { plan: PLAN } as const satisfies { readonly [name: string]: BlockView };
