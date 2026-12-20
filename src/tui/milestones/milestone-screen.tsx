import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useCallback, useMemo, useState } from "react";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { STATUS_ICONS } from "../../core/icons.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import { DESCRIPTION_WIDTH } from "../plans/description-screen.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import { cursorRow } from "../state/milestones-page.ts";
import { useColours, useIcons } from "../theme.tsx";
import { useDescriptionData, useDescriptionProblems } from "../tickets/description-data.ts";
import { WIDE_TICKET_COLUMNS } from "../tickets/layout.ts";
import { lineWidth } from "../widgets/cut.ts";
import { Reader } from "../widgets/markdown/reader.tsx";
import { ProgressBar } from "../widgets/progress-bar.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { type Column, Table } from "../widgets/table.tsx";
import { Line } from "../widgets/text.tsx";
import { screenMilestone } from "./commands.ts";
import { BAR_WIDTH, progressText } from "./milestones-page.tsx";

const KEEP_FOCUS = () => {};

/** The share of the screen's rows a description takes at most, so the tickets keep the most. */
const DESCRIPTION_SHARE = 1 / 3;
/** The share of a wide screen's columns the description beside the tickets takes at most. */
const SIDE_SHARE = 2 / 5;

/** A box's rows once laid out, and the size callback that measures them. */
function useMeasuredRows() {
  const [rows, setRows] = useState<number | undefined>(undefined);
  const onSize = useCallback(function (this: BoxRenderable) {
    if (this.height > 0) setRows((was) => (was === this.height ? was : this.height));
  }, []);
  return [rows, onSize] as const;
}

/**
 * The milestone the screen names: its name, its date, its progress, its description when it has
 * one, and its tickets in rank order, each with its status. A screen whose milestone is gone is
 * closed by the state.
 */
export function MilestoneScreen() {
  const app = useAppStore();
  const state = useAppState();
  const { screen, isTop, active } = useScreen();
  const colours = useColours();
  const icons = useIcons();
  const shown = state === undefined ? undefined : screenMilestone(state, screen.milestoneId);
  const tickets = shown?.tickets;
  const page = state?.milestonesPage;
  const cursor =
    tickets === undefined || page === undefined
      ? undefined
      : tickets[cursorRow(tickets, page.ticket, page.ticketIndex)]?.id;

  // Widths come from the whole project, so every milestone's screen, an empty one too, lays out alike.
  const allTickets = state?.project?.tickets;
  const statuses = state?.project?.statuses;
  const columns = useMemo((): readonly Column<TicketRecord>[] => {
    let most = 0;
    for (const ticket of allTickets ?? []) most = Math.max(most, ticket.id);
    let widestStatus = lineWidth("Status");
    for (const status of statuses ?? []) {
      widestStatus = Math.max(widestStatus, lineWidth(status.name) + 2);
    }
    return [
      {
        id: "id",
        title: "#",
        width: Math.max(1, String(most).length),
        align: "right",
        value: (ticket) => String(ticket.id),
      },
      { id: "title", title: "Title", minWidth: 12, value: (ticket) => ticket.title },
      {
        id: "status",
        title: "Status",
        // The last column: a cell more keeps the widest status off the border.
        width: widestStatus + 1,
        value: (ticket) => `${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`,
        tone: (ticket) => STATUS_TOKENS[ticket.category],
      },
    ];
  }, [allTickets, statuses, icons]);
  const { width: screenWidth } = useScreenSize();
  const wide = screenWidth >= WIDE_TICKET_COLUMNS;
  const [rows, onSize] = useMeasuredRows();
  const [sideRows, onSideSize] = useMeasuredRows();

  const project = state?.project ?? undefined;
  if (app === undefined || shown === undefined || tickets === undefined || project === undefined) {
    return null;
  }
  const { milestone } = shown;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0} onSizeChange={onSize}>
      <box flexDirection="column" flexShrink={0} paddingLeft={1} paddingBottom={1}>
        <Line bold fg={colours.accent}>
          {milestone.name}
        </Line>
        {milestone.date === null ? null : <Line fg={colours.mutedText}>{milestone.date}</Line>}
        {/* With no ticket there is no progress, and the table below says it is empty; the row
        stays, so the table stands where it does for any milestone. */}
        {milestone.tickets === 0 ? (
          <box height={1} flexShrink={0} />
        ) : (
          <box flexDirection="row" height={1} gap={1}>
            <ProgressBar done={milestone.complete} total={milestone.tickets} width={BAR_WIDTH} />
            <Line grow>{progressText(milestone)}</Line>
          </box>
        )}
      </box>
      {wide || milestone.description === null || rows === undefined ? null : (
        <MilestoneDescription
          app={app}
          project={project}
          description={milestone.description}
          rows={Math.max(3, Math.floor(rows * DESCRIPTION_SHARE))}
          active={active}
        />
      )}
      <box flexDirection="row" flexGrow={1} flexBasis={0} gap={1} onSizeChange={onSideSize}>
        <Table
          title="Tickets"
          rows={tickets}
          rowKey={(ticket) => ticket.id}
          columns={columns}
          cursor={cursor}
          onCursorChange={(key) => {
            const id = Number(key);
            app.actions.selectMilestoneTicket(
              id,
              tickets.findIndex((ticket) => ticket.id === id),
            );
          }}
          empty="No tickets in this milestone"
          focused={isTop}
          onFocusRequest={KEEP_FOCUS}
          active={active}
        />
        {/* The column is kept from the first frame, so the tickets never draw wider and narrow. */}
        {!wide || milestone.description === null ? null : (
          <box
            flexDirection="column"
            flexShrink={0}
            width={Math.min(DESCRIPTION_WIDTH, Math.floor(screenWidth * SIDE_SHARE))}
          >
            {sideRows === undefined ? null : (
              <MilestoneDescription
                app={app}
                project={project}
                description={milestone.description}
                rows={sideRows}
                active={active}
              />
            )}
          </box>
        )}
      </box>
    </box>
  );
}

/** The description, read-only and not focused: the wheel scrolls it, and `d` shows it whole. */
function MilestoneDescription(props: {
  app: AppStore;
  project: ProjectState;
  description: string;
  rows: number;
  active: ReactiveMatcher;
}) {
  const data = useDescriptionData(props.app, props.project);
  const findProblems = useDescriptionProblems(props.project);
  return (
    <Reader
      title="Description"
      body={props.description}
      problems={findProblems}
      data={data}
      readOnly
      fitRows={props.rows}
      onFocusRequest={KEEP_FOCUS}
      active={props.active}
    />
  );
}
