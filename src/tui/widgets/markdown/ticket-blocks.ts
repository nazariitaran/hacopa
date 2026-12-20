// The ticket blocks: ticket-list, ticket-table and progress. Pure: no OpenTUI or React.

import type { MilestoneRecord } from "../../../core/entities/milestone.ts";
import type { StatusRecord } from "../../../core/entities/status.ts";
import {
  matchingTickets,
  type TicketFilter,
  type TicketRecord,
} from "../../../core/entities/ticket.ts";
import { STATUS_ICONS } from "../../../core/icons.ts";
import { TICKET_TABLE_COLUMNS } from "../../../core/markdown/block-specs.ts";
import { sanitize } from "../../../core/sanitize.ts";
import { STATUS_TOKENS } from "../../../core/themes/tokens.ts";
import {
  firstDirection,
  reverseSort,
  shortLocalTime,
  sortTickets,
  type TableColumn,
  type TicketTableSort,
} from "../../state/ticket-table.ts";
import { filledCells, PROGRESS_DONE_CELL, PROGRESS_LEFT_CELL } from "../progress.ts";
import {
  type BlockView,
  cells,
  cutRuns,
  type Laid,
  type PageLine,
  padRuns,
  type Run,
  type RunStyle,
  runsWidth,
  type Stop,
  type ViewContext,
} from "./runs.ts";

const TEXT: RunStyle = { fg: "text" };
const MUTED: RunStyle = { fg: "mutedText" };
const RULE: RunStyle = { fg: "border" };
const HEADER: RunStyle = { fg: "mutedText", bold: true };
const HEADER_SORTED: RunStyle = { fg: "accent", bold: true };
const PROGRESS_DONE: RunStyle = { fg: "success" };
const PROGRESS_LEFT: RunStyle = { fg: "border" };

const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const POSITIVE_INT = /^[1-9][0-9]*$/;
const UPDATED_WIDTH = 16;
const MOST_ASSIGNEE_WIDTH = 16;
const MOST_MILESTONE_WIDTH = 16;
const MAX_BAR_WIDTH = 24;
const GAP = 1;
const GAP_RUN: Run = { text: " ", style: TEXT };

function emptyLaid(width: number): Laid {
  return {
    lines: [{ runs: cutRuns([{ text: "No tickets", style: MUTED }], width, true) }],
    stops: [],
  };
}

const STATUS_STYLES = {
  backlog: { fg: STATUS_TOKENS.backlog },
  unstarted: { fg: STATUS_TOKENS.unstarted },
  started: { fg: STATUS_TOKENS.started },
  complete: { fg: STATUS_TOKENS.complete },
} as const satisfies Record<string, RunStyle>;

/** Plain one-line text: escape sequences stripped, line breaks and tabs made spaces. */
function oneLine(text: string): string {
  if (PRINTABLE_ASCII.test(text)) return text;
  return sanitize(text).replace(/[\n\t]/g, " ");
}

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

function matchedTickets(
  attrs: Record<string, string>,
  context: ViewContext,
): {
  tickets: TicketRecord[];
  statuses: readonly StatusRecord[];
  milestones: readonly MilestoneRecord[];
} {
  const project = context.data.project;
  if (project === undefined) return { tickets: [], statuses: [], milestones: [] };
  return {
    tickets: matchingTickets(project.tickets, filterFromAttrs(attrs)),
    statuses: project.statuses,
    milestones: project.milestones,
  };
}

function openTicketAction(id: number, context: ViewContext): (() => void) | undefined {
  if (context.data.openTicket === undefined) return undefined;
  return () => {
    context.data.openTicket?.(id);
  };
}

function moreLine(extra: number, width: number): PageLine {
  return { runs: cutRuns([{ text: `and ${extra} more`, style: MUTED }], width, true) };
}

// ---------------------------------------------------------------------------------------------
// Ticket list

const TICKET_LIST: BlockView = {
  layout(node, context) {
    const { tickets } = matchedTickets(node.attrs, context);
    if (tickets.length === 0) return emptyLaid(context.width);
    const limit = limitFromAttrs(node.attrs);
    const shown = limit !== undefined && tickets.length > limit ? tickets.slice(0, limit) : tickets;
    const lines: PageLine[] = [];
    const stops: Stop[] = [];
    for (const [index, ticket] of shown.entries()) {
      const runs: Run[] = [
        {
          text: context.icons[STATUS_ICONS[ticket.category]],
          style: STATUS_STYLES[ticket.category],
        },
        GAP_RUN,
        { text: `#${ticket.id}`, style: MUTED },
        GAP_RUN,
        { text: oneLine(ticket.title), style: TEXT },
      ];
      if (ticket.assignee !== null) {
        runs.push({ text: ` @${oneLine(ticket.assignee)}`, style: MUTED });
      }
      const fitted = cutRuns(runs, context.width, true);
      lines.push({ runs: fitted });
      const open = openTicketAction(ticket.id, context);
      if (open !== undefined) {
        stops.push({
          key: `${node.id}:ticket:${ticket.id}`,
          line: index,
          height: 1,
          from: 0,
          to: Math.max(1, runsWidth(fitted)),
          actions: { act: open, click: open },
        });
      }
    }
    if (limit !== undefined && tickets.length > limit) {
      lines.push(moreLine(tickets.length - limit, context.width));
    }
    return { lines, stops };
  },
};

// ---------------------------------------------------------------------------------------------
// Ticket table

// The block's columns are the spec's, each one the table view's too, so they share its sort.
const BLOCK_COLUMNS = TICKET_TABLE_COLUMNS satisfies readonly TableColumn[];
type BlockColumn = (typeof BLOCK_COLUMNS)[number];

function isBlockColumn(value: string): value is BlockColumn {
  return (BLOCK_COLUMNS as readonly string[]).includes(value);
}

const COLUMN_TITLES: { readonly [K in BlockColumn]: string } = {
  id: "#",
  title: "Title",
  status: "Status",
  milestone: "Milestone",
  tags: "Tags",
  assignee: "Assignee",
  updated: "Updated",
};

function columnsFromAttrs(attrs: Record<string, string>): BlockColumn[] {
  const raw = attrs.columns;
  if (raw === undefined) return [...BLOCK_COLUMNS];
  const kept: BlockColumn[] = [];
  for (const part of raw.split(",")) {
    if (isBlockColumn(part) && !kept.includes(part)) kept.push(part);
  }
  return kept.length > 0 ? kept : [...BLOCK_COLUMNS];
}

function initialSort(attrs: Record<string, string>): TicketTableSort | null {
  const column = attrs.sort;
  if (column === undefined || !isBlockColumn(column)) return null;
  const direction =
    attrs.desc === "yes"
      ? "descending"
      : attrs.desc === "no"
        ? "ascending"
        : firstDirection(column);
  return { column, direction };
}

function nextColumnSort(
  sort: TicketTableSort | null,
  columns: readonly BlockColumn[],
): TicketTableSort | null {
  const index = sort === null ? 0 : (columns as readonly TableColumn[]).indexOf(sort.column) + 1;
  const column = columns[index];
  return column === undefined ? null : { column, direction: firstDirection(column) };
}

/** A cell's runs fitted to `width` cells, cut with `…` if wider, padded to `width`. */
function fitCell(text: string, width: number, align: "left" | "right", style: RunStyle): Run[] {
  if (PRINTABLE_ASCII.test(text)) {
    let shown = text;
    if (shown.length > width) {
      shown = width <= 1 ? "…" : `${shown.slice(0, width - 1).trimEnd()}…`;
    }
    const pad = width - shown.length;
    const padded =
      pad <= 0
        ? shown
        : align === "right"
          ? `${" ".repeat(pad)}${shown}`
          : `${shown}${" ".repeat(pad)}`;
    return [{ text: padded, style }];
  }
  const shown = cutRuns([{ text, style }], width, true);
  const pad = Math.max(0, width - runsWidth(shown));
  if (pad === 0) return shown;
  if (align === "right") return [{ text: " ".repeat(pad), style: TEXT }, ...shown];
  return padRuns(shown, width, TEXT);
}

/** Column widths that fit in `totalWidth`, shrinking widest first when needed. */
function allocateWidths(
  columns: readonly BlockColumn[],
  tickets: readonly TicketRecord[],
  statuses: readonly StatusRecord[],
  milestones: readonly MilestoneRecord[],
  totalWidth: number,
): { shown: BlockColumn[]; widths: number[] } {
  const maxCols = Math.max(1, Math.floor((totalWidth + GAP) / (1 + GAP)));
  const shown = columns.slice(0, maxCols);
  const gapCells = GAP * (shown.length - 1);
  const room = Math.max(shown.length, totalWidth - gapCells);

  let maxId = 0;
  let maxAssignee = 0;
  const needId = shown.includes("id");
  const needAssignee = shown.includes("assignee");
  if (needId || needAssignee) {
    for (const ticket of tickets) {
      if (needId && ticket.id > maxId) maxId = ticket.id;
      if (needAssignee && ticket.assignee !== null && maxAssignee < MOST_ASSIGNEE_WIDTH) {
        const w = cells(oneLine(ticket.assignee));
        if (w > maxAssignee) maxAssignee = w;
      }
    }
  }
  let maxStatus = 0;
  if (shown.includes("status")) {
    for (const status of statuses) {
      const w = cells(oneLine(status.name)) + 2;
      if (w > maxStatus) maxStatus = w;
    }
    if (maxStatus === 0) {
      for (const ticket of tickets) {
        const w = cells(oneLine(ticket.status)) + 2;
        if (w > maxStatus) maxStatus = w;
      }
    }
  }

  let maxMilestone = 0;
  if (shown.includes("milestone")) {
    const names =
      milestones.length > 0
        ? milestones.map((milestone) => milestone.name)
        : tickets.map((ticket) => ticket.milestone ?? "");
    for (const name of names) {
      if (maxMilestone >= MOST_MILESTONE_WIDTH) break;
      const w = cells(oneLine(name));
      if (w > maxMilestone) maxMilestone = w;
    }
  }

  const desired = shown.map((column) => {
    const header = COLUMN_TITLES[column].length + 2;
    switch (column) {
      case "id":
        return Math.max(header, String(maxId).length);
      case "title":
        return 12;
      case "status":
        return Math.max(header, maxStatus);
      case "milestone":
        return Math.max(header, Math.min(maxMilestone, MOST_MILESTONE_WIDTH));
      case "tags":
        return 8;
      case "assignee":
        return Math.max(header, Math.min(maxAssignee, MOST_ASSIGNEE_WIDTH));
      case "updated":
        return UPDATED_WIDTH;
      default:
        return header;
    }
  });

  const sum = desired.reduce((acc, w) => acc + w, 0);
  if (sum < room) {
    const extra = room - sum;
    const titleAt = shown.indexOf("title");
    const tagsAt = shown.indexOf("tags");
    if (titleAt >= 0 && tagsAt >= 0) {
      const forTitle = Math.ceil((extra * 2) / 3);
      desired[titleAt] = (desired[titleAt] ?? 0) + forTitle;
      desired[tagsAt] = (desired[tagsAt] ?? 0) + (extra - forTitle);
    } else if (titleAt >= 0) {
      desired[titleAt] = (desired[titleAt] ?? 0) + extra;
    } else if (tagsAt >= 0) {
      desired[tagsAt] = (desired[tagsAt] ?? 0) + extra;
    }
    return { shown, widths: desired };
  }
  if (sum === room) return { shown, widths: desired };

  // Shrink widest columns first, down to 1 cell each.
  const order = desired
    .map((_, index) => index)
    .sort((a, b) => (desired[a] ?? 0) - (desired[b] ?? 0));
  const widths = desired.slice();
  let left = room;
  for (const [rank, index] of order.entries()) {
    const share = Math.floor(left / (order.length - rank));
    const width = Math.min(desired[index] ?? 1, Math.max(1, share));
    widths[index] = width;
    left -= width;
  }
  return { shown, widths };
}

const TICKET_TABLE: BlockView = {
  layout(node, context) {
    const { tickets, statuses, milestones } = matchedTickets(node.attrs, context);
    if (tickets.length === 0) return emptyLaid(context.width);
    const requested = columnsFromAttrs(node.attrs);
    const { shown: columns, widths } = allocateWidths(
      requested,
      tickets,
      statuses,
      milestones,
      context.width,
    );
    const tableWidth = widths.reduce((acc, w) => acc + w, 0) + GAP * (columns.length - 1);

    const sortKey = `${node.id}:sort`;
    const initial = initialSort(node.attrs);
    const currentSort = () => context.state.get<TicketTableSort | null>(sortKey, initial);
    const sort = currentSort();
    const sorted = sortTickets(tickets, statuses, sort, milestones);
    const limit = limitFromAttrs(node.attrs);
    const rows = limit !== undefined && sorted.length > limit ? sorted.slice(0, limit) : sorted;

    // Header line with sort indicator on the sorted column.
    const headerRuns: Run[] = [];
    for (const [index, column] of columns.entries()) {
      if (index > 0) headerRuns.push(GAP_RUN);
      const width = widths[index] ?? 1;
      const isSorted = sort?.column === column;
      const mark = isSorted
        ? ` ${sort.direction === "ascending" ? context.icons.sortAscending : context.icons.sortDescending}`
        : "";
      const title = `${COLUMN_TITLES[column]}${mark}`;
      headerRuns.push(
        ...fitCell(
          title,
          width,
          column === "id" ? "right" : "left",
          isSorted ? HEADER_SORTED : HEADER,
        ),
      );
    }

    const lines: PageLine[] = [
      { runs: headerRuns },
      { runs: [{ text: "─".repeat(tableWidth), style: RULE }] },
    ];

    // Pre-format status cells once per distinct status name, avoiding repeated Unicode width calls.
    const statusWidth = columns.includes("status") ? (widths[columns.indexOf("status")] ?? 1) : 0;
    const statusCells = new Map<string, readonly Run[]>();
    const statusCell = (ticket: TicketRecord): readonly Run[] => {
      const key = `${ticket.category}\0${ticket.status}`;
      let cached = statusCells.get(key);
      if (cached === undefined) {
        const label = `${context.icons[STATUS_ICONS[ticket.category]]} ${oneLine(ticket.status)}`;
        cached = fitCell(label, statusWidth, "left", STATUS_STYLES[ticket.category]);
        statusCells.set(key, cached);
      }
      return cached;
    };

    const sortNext = () => {
      context.state.set(sortKey, nextColumnSort(currentSort(), columns));
    };
    const sortReverse = () => {
      const next = reverseSort(currentSort());
      if (next === null) return false;
      context.state.set(sortKey, next);
    };

    const stops: Stop[] = [];
    for (const [rowIndex, ticket] of rows.entries()) {
      const rowRuns: Run[] = [];
      for (const [colIndex, column] of columns.entries()) {
        if (colIndex > 0) rowRuns.push(GAP_RUN);
        const width = widths[colIndex] ?? 1;
        switch (column) {
          case "id":
            rowRuns.push(...fitCell(String(ticket.id), width, "right", MUTED));
            break;
          case "title":
            rowRuns.push(...fitCell(oneLine(ticket.title), width, "left", TEXT));
            break;
          case "status":
            rowRuns.push(...statusCell(ticket));
            break;
          case "milestone":
            rowRuns.push(
              ...fitCell(
                ticket.milestone === null ? "" : oneLine(ticket.milestone),
                width,
                "left",
                TEXT,
              ),
            );
            break;
          case "tags":
            rowRuns.push(
              ...fitCell(
                ticket.tags.length === 0 ? "" : oneLine(ticket.tags.join(", ")),
                width,
                "left",
                TEXT,
              ),
            );
            break;
          case "assignee":
            rowRuns.push(
              ...fitCell(
                ticket.assignee === null ? "" : oneLine(ticket.assignee),
                width,
                "left",
                TEXT,
              ),
            );
            break;
          case "updated":
            rowRuns.push(...fitCell(shortLocalTime(ticket.updated), width, "left", MUTED));
            break;
        }
      }
      lines.push({ runs: rowRuns });
      const open = openTicketAction(ticket.id, context);
      stops.push({
        key: `${node.id}:row:${rowIndex}`,
        line: rowIndex + 2,
        height: 1,
        from: 0,
        to: Math.max(1, tableWidth),
        actions: {
          ...(open === undefined ? {} : { act: open, click: open }),
          sortNext,
          ...(sort === null ? {} : { sortReverse }),
        },
      });
    }

    if (limit !== undefined && sorted.length > limit) {
      lines.push(moreLine(sorted.length - limit, context.width));
    }
    return { lines, stops };
  },
};

// ---------------------------------------------------------------------------------------------
// Progress

const PROGRESS: BlockView = {
  layout(node, context) {
    const { tickets } = matchedTickets(node.attrs, context);
    if (tickets.length === 0) return emptyLaid(context.width);
    let done = 0;
    for (const ticket of tickets) {
      if (ticket.category === "complete") done++;
    }
    const total = tickets.length;
    const label = `${done} of ${total} done`;
    const barWidth = Math.min(MAX_BAR_WIDTH, Math.max(0, context.width - label.length - 1));
    if (barWidth === 0) {
      return {
        lines: [{ runs: cutRuns([{ text: label, style: TEXT }], context.width, true) }],
        stops: [],
      };
    }
    const filled = filledCells(done, total, barWidth);
    const left = barWidth - filled;
    const runs: Run[] = [];
    if (filled > 0) runs.push({ text: PROGRESS_DONE_CELL.repeat(filled), style: PROGRESS_DONE });
    if (left > 0) runs.push({ text: PROGRESS_LEFT_CELL.repeat(left), style: PROGRESS_LEFT });
    runs.push({ text: ` ${label}`, style: TEXT });
    return { lines: [{ runs }], stops: [] };
  },
};

export const TICKET_VIEWS = {
  "ticket-list": TICKET_LIST,
  "ticket-table": TICKET_TABLE,
  progress: PROGRESS,
} as const satisfies { readonly [name: string]: BlockView };
