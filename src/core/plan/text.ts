import { ICONS, READINESS_ICONS } from "../icons.ts";
import { cardLabel } from "./geometry.ts";
import type { PlanGraph, PlanNode } from "./layout.ts";
import type { PlanTrace } from "./trace.ts";

/** Cut to `max` cells, with `…` at the cut. */
function fit(text: string, max: number): string {
  if (Bun.stringWidth(text) <= max) return text;
  let out = "";
  let width = 0;
  for (const char of text) {
    const w = Bun.stringWidth(char);
    if (width + w > max - 1) break;
    out += char;
    width += w;
  }
  return `${out}…`;
}

function pad(text: string, width: number): string {
  const cut = fit(text, width);
  return cut + " ".repeat(Math.max(0, width - Bun.stringWidth(cut)));
}

/**
 * The plan as a text grid, in the Unicode icons: a column per step and a band per lane, each card
 * its readiness mark, `#id` and title over the ids it waits for. With a trace, `»` marks the
 * origin, `↑` what it needs and `↓` what it unblocks.
 */
export function planText(graph: PlanGraph, trace: PlanTrace | null = null, cellWidth = 26): string {
  const { layout } = graph;
  if (layout.nodes.length === 0) return "the plan holds no tickets";
  const icons = ICONS.unicode;
  const needs = new Set(trace?.needs);
  const unblocks = new Set(trace?.unblocks);
  const traceMark = (id: number) =>
    trace === null
      ? ""
      : id === trace.origin
        ? "»"
        : needs.has(id)
          ? "↑"
          : unblocks.has(id)
            ? "↓"
            : " ";

  const laneWidth = graph.lanesShown
    ? Math.max(...graph.laneLabels.map((label) => Bun.stringWidth(label))) + 2
    : 0;
  const cell = new Map<string, PlanNode>();
  for (const node of layout.nodes) cell.set(`${node.lane}:${node.step}:${node.slot}`, node);
  const steps = Array.from({ length: layout.steps }, (_, step) => step);
  const row = (lead: string, cells: readonly string[]) =>
    (pad(lead, laneWidth) + cells.map((text) => `${pad(text, cellWidth)}  `).join("")).trimEnd();

  const lines = [
    row(
      "",
      steps.map((step) => `step ${step + 1}`),
    ),
  ];
  const rule = "─".repeat(laneWidth + layout.steps * (cellWidth + 2) - 2);
  graph.laneLabels.forEach((label, lane) => {
    lines.push(rule);
    for (let slot = 0; slot < (graph.laneRows[lane] ?? 1); slot++) {
      const nodes = steps.map((step) => cell.get(`${lane}:${step}:${slot}`));
      const titles = nodes.map((node) => {
        if (node === undefined) return "";
        const title = graph.tickets.get(node.ticket)?.title ?? "";
        const mark = icons[READINESS_ICONS[node.readiness]];
        return `${traceMark(node.ticket)}${mark} ${cardLabel(node.ticket)} ${title}`;
      });
      const waits = nodes.map((node) => {
        if (node === undefined) return "";
        if (node.outside) return "  outside the plan";
        const deps = graph.waitsFor.get(node.ticket) ?? [];
        return deps.length === 0 ? "" : `  ← ${deps.map(cardLabel).join(", ")}`;
      });
      lines.push(row(slot === 0 ? label : "", titles));
      lines.push(row("", waits));
    }
  });
  return lines.join("\n");
}
