import { matchingTickets, type TicketFilter, type TicketRecord } from "../../entities/ticket.ts";
import { ICONS } from "../../icons.ts";
import { foldName } from "../../names.ts";
import { planHolds } from "../../plan/filter.ts";
import { LANE_KINDS } from "../../plan/lanes.ts";
import { layoutPlan, planInput } from "../../plan/layout.ts";
import { READINESS_ICONS } from "../../plan/readiness.ts";
import { filledCells, PROGRESS_DONE_CELL, PROGRESS_LEFT_CELL } from "../../progress.ts";
import {
  firstDirection,
  isTableColumn,
  sortTickets,
  type TableColumn,
  type TicketTableSort,
} from "../../ticket-sort.ts";
import { TICKET_TABLE_COLUMNS } from "../block-specs.ts";
import type { Block } from "../blocks.ts";
import { parseHeader } from "../segments.ts";
import type { ExportContext } from "./context.ts";
import { escapeMermaidLabel, escapeTableCell, isoDate, oneLine } from "./text.ts";

const POSITIVE_INT = /^[1-9][0-9]*$/;
const PROGRESS_BAR_WIDTH = 20;

const COLUMN_TITLES: { readonly [K in TableColumn]: string } = {
  id: "#",
  title: "Title",
  status: "Status",
  milestone: "Milestone",
  tags: "Tags",
  assignee: "Assignee",
  updated: "Updated",
};

function filterFromAttrs(attrs: Record<string, string>): TicketFilter {
  const filter: {
    status?: string;
    category?: string;
    tag?: string;
    assignee?: string;
    milestone?: string;
  } = {};
  if (attrs.status !== undefined) filter.status = attrs.status;
  if (attrs.category !== undefined) filter.category = attrs.category;
  if (attrs.tag !== undefined) filter.tag = attrs.tag;
  if (attrs.assignee !== undefined) filter.assignee = attrs.assignee;
  if (attrs.milestone !== undefined) filter.milestone = attrs.milestone;
  return filter;
}

function limitFromAttrs(attrs: Record<string, string>): number | undefined {
  const raw = attrs.limit;
  if (raw === undefined || !POSITIVE_INT.test(raw)) return undefined;
  const value = Number(raw);
  return Number.isSafeInteger(value) ? value : undefined;
}

function columnsFromAttrs(attrs: Record<string, string>): TableColumn[] {
  const raw = attrs.columns;
  if (raw === undefined) return [...TICKET_TABLE_COLUMNS];
  const kept: TableColumn[] = [];
  for (const part of raw.split(",")) {
    if (isTableColumn(part) && !kept.includes(part)) kept.push(part);
  }
  return kept.length > 0 ? kept : [...TICKET_TABLE_COLUMNS];
}

function sortFromAttrs(attrs: Record<string, string>): TicketTableSort | null {
  const column = attrs.sort;
  if (column === undefined || !isTableColumn(column)) return null;
  const direction =
    attrs.desc === "yes"
      ? "descending"
      : attrs.desc === "no"
        ? "ascending"
        : firstDirection(column);
  return { column, direction };
}

function renderTicketList(attrs: Record<string, string>, ctx: ExportContext): string {
  const matched = matchingTickets(ctx.tickets, filterFromAttrs(attrs));
  if (matched.length === 0) return "*No tickets*";
  const limit = limitFromAttrs(attrs);
  const shown = limit !== undefined && matched.length > limit ? matched.slice(0, limit) : matched;
  const lines = shown.map((ticket) => {
    const box = ticket.category === "complete" ? "x" : " ";
    const assignee = ticket.assignee === null ? "" : ` ${oneLine(ticket.assignee)}`;
    return `- [${box}] #${ticket.id} ${oneLine(ticket.title)} *(${oneLine(ticket.status)})*${assignee}`;
  });
  if (limit !== undefined && matched.length > limit) {
    lines.push("", `*and ${matched.length - limit} more*`);
  }
  return lines.join("\n");
}

function tableCell(ticket: TicketRecord, col: TableColumn): string {
  switch (col) {
    case "id":
      return `#${ticket.id}`;
    case "title":
      return escapeTableCell(ticket.title);
    case "status":
      return escapeTableCell(ticket.status);
    case "milestone":
      return ticket.milestone === null ? "" : escapeTableCell(ticket.milestone);
    case "tags":
      return ticket.tags.length === 0 ? "" : escapeTableCell(ticket.tags.join(", "));
    case "assignee":
      return ticket.assignee === null ? "" : escapeTableCell(ticket.assignee);
    case "updated":
      return isoDate(ticket.updated);
  }
}

function renderTicketTable(attrs: Record<string, string>, ctx: ExportContext): string {
  const matched = matchingTickets(ctx.tickets, filterFromAttrs(attrs));
  if (matched.length === 0) return "*No tickets*";
  const columns = columnsFromAttrs(attrs);
  const sort = sortFromAttrs(attrs);
  const sorted = sortTickets(matched, ctx.statuses, sort, ctx.milestones);
  const limit = limitFromAttrs(attrs);
  const shown = limit !== undefined && sorted.length > limit ? sorted.slice(0, limit) : sorted;

  const header = `| ${columns.map((col) => COLUMN_TITLES[col]).join(" | ")} |`;
  const divider = `| ${columns.map((col) => (col === "id" ? "---:" : ":---")).join(" | ")} |`;
  const rows = shown.map(
    (ticket) => `| ${columns.map((col) => tableCell(ticket, col)).join(" | ")} |`,
  );

  const parts = [header, divider, ...rows];
  if (limit !== undefined && sorted.length > limit) {
    parts.push("", `*and ${sorted.length - limit} more*`);
  }
  return parts.join("\n");
}

function renderProgress(attrs: Record<string, string>, ctx: ExportContext): string {
  const matched = matchingTickets(ctx.tickets, filterFromAttrs(attrs));
  if (matched.length === 0) return "*No tickets*";
  let done = 0;
  for (const ticket of matched) {
    if (ticket.category === "complete") done++;
  }
  const total = matched.length;
  const pct = Math.round((done / total) * 100);
  const filled = filledCells(done, total, PROGRESS_BAR_WIDTH);
  const bar =
    PROGRESS_DONE_CELL.repeat(filled) + PROGRESS_LEFT_CELL.repeat(PROGRESS_BAR_WIDTH - filled);
  return `\`${bar}\` **${done} of ${total} done (${pct}%)**`;
}

function renderPlan(attrs: Record<string, string>, ctx: ExportContext): string {
  const name = attrs.name;
  if (name === undefined) {
    return "> [!WARNING]\n> `::plan` needs `name=<plan>`.";
  }
  const plan = ctx.plansByName.get(foldName(name));
  if (plan === undefined) {
    return `> [!WARNING]\n> Plan "${oneLine(name)}" does not exist.`;
  }
  const graph = layoutPlan(planInput(planHolds(plan.filter), ctx.tickets, LANE_KINDS[plan.lanes]));
  if (graph.layout.nodes.length === 0) {
    return `**${oneLine(plan.name)}**\n\n*The plan holds no tickets.*`;
  }

  let total = 0;
  let complete = 0;
  for (const node of graph.layout.nodes) {
    if (node.outside) continue;
    total++;
    if (graph.tickets.get(node.ticket)?.category === "complete") complete++;
  }

  const icons = ICONS.unicode;
  const nodeLine = (
    ticketId: number,
    outside: boolean,
    readiness: keyof typeof READINESS_ICONS,
  ) => {
    const ticket = graph.tickets.get(ticketId);
    const mark = icons[READINESS_ICONS[readiness]];
    const title = ticket === undefined ? "" : ` ${ticket.title}`;
    const suffix = outside ? " (outside)" : "";
    const label = escapeMermaidLabel(`${mark} #${ticketId}${title}${suffix}`);
    return outside ? `t${ticketId}(["${label}"])` : `t${ticketId}["${label}"]`;
  };

  const mermaid: string[] = ["flowchart LR"];
  if (graph.lanesShown) {
    const byLane = new Map<number, (typeof graph.layout.nodes)[number][]>();
    for (const node of graph.layout.nodes) {
      const list = byLane.get(node.lane) ?? [];
      list.push(node);
      byLane.set(node.lane, list);
    }
    graph.laneLabels.forEach((label, lane) => {
      const nodes = byLane.get(lane);
      if (nodes === undefined || nodes.length === 0) return;
      mermaid.push(`  subgraph lane_${lane}["${escapeMermaidLabel(label)}"]`);
      for (const node of nodes) {
        mermaid.push(`    ${nodeLine(node.ticket, node.outside, node.readiness)}`);
      }
      mermaid.push("  end");
    });
  } else {
    for (const node of graph.layout.nodes) {
      mermaid.push(`  ${nodeLine(node.ticket, node.outside, node.readiness)}`);
    }
  }

  for (const node of graph.layout.nodes) {
    const deps = graph.waitsFor.get(node.ticket) ?? [];
    for (const dep of deps) {
      const depNode = graph.nodes.get(dep);
      const arrow = depNode?.outside ? "-.->" : "-->";
      mermaid.push(`  t${dep} ${arrow} t${node.ticket}`);
    }
  }

  return `**${oneLine(plan.name)}** (${complete} of ${total} complete)\n\n\`\`\`mermaid\n${mermaid.join("\n")}\n\`\`\``;
}

export function renderLeaf(block: Block, ctx: ExportContext): string {
  const { attrs } = parseHeader(block.rest);
  switch (block.name) {
    case "ticket-list":
      return renderTicketList(attrs, ctx);
    case "ticket-table":
      return renderTicketTable(attrs, ctx);
    case "progress":
      return renderProgress(attrs, ctx);
    case "plan":
      return renderPlan(attrs, ctx);
    default:
      return ctx.lines[block.line] ?? "";
  }
}
