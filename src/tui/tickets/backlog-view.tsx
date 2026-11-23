import type { BoxRenderable } from "@opentui/core";
import { useMemo, useRef } from "react";
import type { TicketRecord } from "../../core/ticket.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppStore } from "../shell/app-slot.tsx";
import { placeInList } from "../state/ticket-moves.ts";
import { cursorTicket, viewTickets } from "../state/tickets.ts";
import { useControl } from "../widgets/controls.ts";
import { type Column, Table } from "../widgets/table.tsx";
import { BACKLOG_LAYER, BACKLOG_VIEWS, type BacklogControl } from "./backlog-commands.ts";
import { useShownTicket } from "./shown.ts";
import type { TicketViewProps } from "./view.ts";

export const BACKLOG_EMPTY = "No tickets in the backlog";

function backlogOf(tickets: readonly TicketRecord[]): readonly TicketRecord[] {
  return viewTickets("backlog", tickets);
}

function columnsFor(widestId: number): readonly Column<TicketRecord>[] {
  return [
    {
      id: "id",
      title: "Id",
      value: (ticket) => String(ticket.id),
      width: Math.max(2, String(widestId).length),
      align: "right",
    },
    { id: "title", title: "Title", value: (ticket) => ticket.title, minWidth: 12 },
    { id: "tags", title: "Tags", value: (ticket) => ticket.tags.join(", "), width: 18 },
    { id: "assignee", title: "Assignee", value: (ticket) => ticket.assignee ?? "", width: 12 },
  ];
}

/**
 * The tickets in the Backlog status, in rank order. Its commands move the ticket under the cursor
 * within the backlog, one service call each; tickets of other statuses keep their places.
 */
export function BacklogView(props: TicketViewProps) {
  const { tickets, selected, onSelect, active } = props;
  const app = useAppStore();
  const box = useRef<BoxRenderable | null>(null);
  const list = backlogOf(tickets);
  const cursor = cursorTicket(list, tickets, selected);
  useShownTicket(() => cursor ?? null);

  const control = useMemo(
    (): BacklogControl => ({
      move(move) {
        const project = app?.getState().project;
        if (app === undefined || project === undefined || project === null) return false;
        const { tickets: now } = project;
        const backlog = backlogOf(now);
        const id = cursorTicket(backlog, now, app.getState().ticketsPage.selected);
        if (id === undefined || placeInList(backlog, id, move) === undefined) return false;
        // The cursor follows the ticket it moves, whatever the selection was before.
        app.actions.selectTicket(id);
        void app.actions.moveTicket(id, move, backlogOf);
        return true;
      },
    }),
    [app],
  );
  useControl(BACKLOG_VIEWS, box, control);
  useCommandLayer(BACKLOG_LAYER, { target: box, within: true, active });

  const widestId = list.reduce((widest, ticket) => Math.max(widest, ticket.id), 0);
  const columns = useMemo(() => columnsFor(widestId), [widestId]);

  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <Table
        rows={list}
        rowKey={(ticket) => ticket.id}
        columns={columns}
        cursor={cursor}
        onCursorChange={(key) => onSelect(Number(key))}
        empty={BACKLOG_EMPTY}
        focused={props.focused}
        onFocusRequest={props.onFocusRequest}
        active={active}
      />
    </box>
  );
}
