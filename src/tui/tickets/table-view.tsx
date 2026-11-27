import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef, useState } from "react";
import { STATUS_ICONS } from "../../core/icons.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import type { AppStore } from "../state/app-state.ts";
import {
  isTableColumn,
  nextSort,
  reverseSort,
  shortLocalDate,
  sortByColumn,
  type TableColumn,
  TICKET_TABLE_START,
  type TicketTableState,
  tableCount,
  tableRows,
} from "../state/ticket-table.ts";
import { cursorTicket } from "../state/tickets.ts";
import { useColours, useIcons } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { type Column, Table } from "../widgets/table.tsx";
import { Line } from "../widgets/text.tsx";
import { TextField } from "../widgets/text-field.tsx";
import { useShownTicket } from "./shown.ts";
import {
  TICKET_FILTER_LAYER,
  TICKET_TABLE_LAYER,
  TICKET_TABLES,
  type TicketTableControl,
} from "./table-commands.ts";
import type { TicketViewProps } from "./view.ts";

type Part = "table" | "filter";

const FILTER_LABEL = "Filter";
const UPDATED_WIDTH = 10;
const MOST_TAGS_WIDTH = 16;
const MOST_ASSIGNEE_WIDTH = 16;
const MOST_MILESTONE_WIDTH = 16;

/** Which optional columns hold at least one value across `source`, and their bounded widths. */
function optionalColumns(source: readonly TicketRecord[]) {
  let hasMilestone = false;
  let milestone = 0;
  let hasTags = false;
  let tags = 0;
  let hasAssignee = false;
  let assignee = 0;
  for (const ticket of source) {
    if (ticket.milestone !== null) {
      hasMilestone = true;
      if (milestone < MOST_MILESTONE_WIDTH) {
        milestone = Math.max(milestone, lineWidth(ticket.milestone));
      }
    }
    if (ticket.tags.length > 0) {
      hasTags = true;
      if (tags < MOST_TAGS_WIDTH) tags = Math.max(tags, lineWidth(ticket.tags.join(", ")));
    }
    if (ticket.assignee !== null) {
      hasAssignee = true;
      if (assignee < MOST_ASSIGNEE_WIDTH) {
        assignee = Math.max(assignee, lineWidth(ticket.assignee));
      }
    }
    if (
      milestone >= MOST_MILESTONE_WIDTH &&
      tags >= MOST_TAGS_WIDTH &&
      assignee >= MOST_ASSIGNEE_WIDTH
    ) {
      break;
    }
  }
  return {
    hasMilestone,
    milestoneWidth: Math.max(headerWidth("Milestone"), Math.min(milestone, MOST_MILESTONE_WIDTH)),
    hasTags,
    tagsWidth: Math.max(headerWidth("Tags"), Math.min(tags, MOST_TAGS_WIDTH)),
    hasAssignee,
    assigneeWidth: Math.max(headerWidth("Assignee"), Math.min(assignee, MOST_ASSIGNEE_WIDTH)),
  };
}

/** The columns visible for `rows` (falling back to `tickets` when a filter shows none). */
function visibleColumnIds(
  rows: readonly TicketRecord[],
  tickets: readonly TicketRecord[],
  sorted: TableColumn | undefined,
): readonly TableColumn[] {
  const source = rows.length > 0 ? rows : tickets;
  const hasMilestone = sorted === "milestone" || source.some((ticket) => ticket.milestone !== null);
  const hasTags = sorted === "tags" || source.some((ticket) => ticket.tags.length > 0);
  const hasAssignee = sorted === "assignee" || source.some((ticket) => ticket.assignee !== null);
  return [
    "id",
    "title",
    "status",
    ...(hasMilestone ? (["milestone"] as const) : []),
    ...(hasTags ? (["tags"] as const) : []),
    ...(hasAssignee ? (["assignee"] as const) : []),
    "updated",
  ];
}

/**
 * A column's least width: its header with the sort mark beside it, which takes 2 cells. The columns
 * of stored text give up cells down to it before Updated is clipped.
 */
function headerWidth(title: string): number {
  return lineWidth(title) + 2;
}

function tableOf(app: AppStore | undefined): TicketTableState {
  return app?.getState().ticketTable ?? TICKET_TABLE_START;
}

/** The rows the table shows now, read from the state at the moment a key runs. */
function rowsNow(app: AppStore): readonly TicketRecord[] {
  const state = app.getState();
  const project = state.project;
  return project === null ? [] : tableRows(project, state.ticketTable);
}

/**
 * Every ticket as a row: rank order, or the sort the state holds, filtered by the text in the field
 * above it. The sort and the filter are the app state's, so they last through a view switch and
 * another page.
 */
export function TableView(props: TicketViewProps) {
  const { tickets, statuses, milestones, selected, onSelect, focused, active } = props;
  const app = useAppStore();
  const table = useAppState()?.ticketTable ?? TICKET_TABLE_START;
  const colours = useColours();
  const icons = useIcons();
  const [part, setPart] = useState<Part>("table");
  const viewBox = useRef<BoxRenderable | null>(null);
  const filterBox = useRef<BoxRenderable | null>(null);
  const tableBox = useRef<BoxRenderable | null>(null);

  const rows = tableRows({ tickets, statuses, milestones }, table);
  const cursor = cursorTicket(rows, tickets, selected);
  useShownTicket(() => cursor ?? null);

  const latest = useLatest({ props, part, cursor });
  const control = useMemo((): TicketTableControl => {
    const cursorIn = (shown: readonly TicketRecord[]) => {
      const project = app?.getState().project;
      if (project === undefined || project === null) return undefined;
      return cursorTicket(shown, project.tickets, app?.getState().ticketsPage.selected ?? null);
    };
    return {
      focusFilter() {
        if (latest.current.part === "filter") return false;
        setPart("filter");
        return true;
      },
      leaveFilter() {
        if (latest.current.part !== "filter") return false;
        setPart("table");
        return true;
      },
      hasFilter: () => tableOf(app).filter !== "",
      clearFilter() {
        if (app === undefined || tableOf(app).filter === "") return false;
        app.actions.filterTicketTable("");
        return true;
      },
      hasSort: () => tableOf(app).sort !== null,
      hasRows: () => app !== undefined && rowsNow(app).length > 0,
      nextSort() {
        if (app === undefined) return false;
        const state = app.getState();
        const project = state.project;
        const current = tableOf(app).sort;
        const shown = project === null ? [] : tableRows(project, state.ticketTable);
        const visible = visibleColumnIds(shown, project?.tickets ?? [], current?.column);
        app.actions.sortTicketTable(nextSort(current, visible));
        return true;
      },
      reverseSort() {
        const sort = tableOf(app).sort;
        if (app === undefined || sort === null) return false;
        app.actions.sortTicketTable(reverseSort(sort));
        return true;
      },
      move(step: Step) {
        if (app === undefined) return false;
        const shown = rowsNow(app);
        if (shown.length === 0) return false;
        const now = cursorIn(shown);
        const at = shown.findIndex((ticket) => ticket.id === now);
        const next = shown[Math.max(0, Math.min(shown.length - 1, at + step))];
        if (next !== undefined && next.id !== now) latest.current.props.onSelect(next.id);
        return true;
      },
    };
  }, [app, latest]);
  useControl(TICKET_TABLES, viewBox, control);
  useCommandLayer(TICKET_TABLE_LAYER, { target: tableBox, within: true, active });
  useCommandLayer(TICKET_FILTER_LAYER, { target: filterBox, within: true, active });

  const idWidth = useMemo(() => {
    let most = 0;
    for (const ticket of tickets) most = Math.max(most, ticket.id);
    return Math.max(headerWidth("#"), String(most).length);
  }, [tickets]);
  const statusWidth = useMemo(
    () => Math.max(headerWidth("Status"), ...statuses.map((status) => lineWidth(status.name) + 2)),
    [statuses],
  );
  const optional = useMemo(
    () => optionalColumns(rows.length > 0 ? rows : tickets),
    [rows, tickets],
  );
  const sortedColumn = table.sort?.column;
  const showMilestone = optional.hasMilestone || sortedColumn === "milestone";
  const showTags = optional.hasTags || sortedColumn === "tags";
  const showAssignee = optional.hasAssignee || sortedColumn === "assignee";
  const columns = useMemo((): readonly Column<TicketRecord>[] => {
    const list: Column<TicketRecord>[] = [
      {
        id: "id",
        title: "#",
        width: idWidth,
        align: "right",
        value: (ticket) => String(ticket.id),
      },
      {
        id: "title",
        title: "Title",
        minWidth: 12,
        shrinkTo: headerWidth("Title"),
        value: (ticket) => ticket.title,
      },
      {
        id: "status",
        title: "Status",
        width: statusWidth,
        shrinkTo: headerWidth("Status"),
        value: (ticket) => `${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`,
        tone: (ticket) => STATUS_TOKENS[ticket.category],
      },
    ];
    if (showMilestone) {
      list.push({
        id: "milestone",
        title: "Milestone",
        width: optional.milestoneWidth,
        shrinkTo: headerWidth("Milestone"),
        value: (ticket) => ticket.milestone ?? "",
      });
    }
    if (showTags) {
      list.push({
        id: "tags",
        title: "Tags",
        width: optional.tagsWidth,
        shrinkTo: headerWidth("Tags"),
        value: (ticket) => ticket.tags.join(", "),
      });
    }
    if (showAssignee) {
      list.push({
        id: "assignee",
        title: "Assignee",
        width: optional.assigneeWidth,
        shrinkTo: headerWidth("Assignee"),
        value: (ticket) => ticket.assignee ?? "",
      });
    }
    list.push({
      id: "updated",
      title: "Updated",
      width: UPDATED_WIDTH,
      value: (ticket) => shortLocalDate(ticket.updated),
      tone: () => "mutedText",
    });
    return list;
  }, [icons, idWidth, statusWidth, optional, showMilestone, showTags, showAssignee]);

  const count = tableCount(rows.length, tickets.length);
  const ask = (wanted: Part) => {
    setPart(wanted);
    latest.current.props.onFocusRequest();
  };
  return (
    <box ref={viewBox} flexDirection="column" flexGrow={1} flexBasis={0}>
      <box flexDirection="row" height={1} flexShrink={0} columnGap={1}>
        <Line width={lineWidth(FILTER_LABEL)} fg={colours.mutedText}>
          {FILTER_LABEL}
        </Line>
        <box ref={filterBox} flexDirection="column" flexGrow={1} flexBasis={0}>
          <TextField
            value={table.filter}
            onChange={(text) => app?.actions.filterTicketTable(text)}
            placeholder="/ title, tags, milestone, assignee"
            focused={focused && part === "filter"}
            onFocusRequest={() => ask("filter")}
            onSubmit={() => setPart("table")}
            active={active}
          />
        </box>
        <Line width={lineWidth(count)} fg={colours.mutedText}>
          {count}
        </Line>
      </box>
      <box ref={tableBox} flexDirection="column" flexGrow={1} flexBasis={0}>
        <Table
          rows={rows}
          rowKey={(ticket) => ticket.id}
          columns={columns}
          {...(props.changedTickets === undefined
            ? {}
            : {
                isChanged: (ticket: TicketRecord) => props.changedTickets?.has(ticket.id) === true,
              })}
          {...(table.sort === null ? {} : { sort: table.sort })}
          onSortRequest={(column) => {
            if (app !== undefined && isTableColumn(column)) {
              app.actions.sortTicketTable(sortByColumn(tableOf(app).sort, column));
            }
          }}
          cursor={cursor}
          onCursorChange={(key) => onSelect(Number(key))}
          empty={tickets.length === 0 ? "No tickets" : "No ticket matches the filter"}
          focused={focused && part === "table"}
          onFocusRequest={() => ask("table")}
          active={active}
        />
      </box>
    </box>
  );
}
