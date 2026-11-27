import type { TicketRecord } from "../../core/ticket.ts";
import { cursorTicket, rankPositions } from "../state/tickets.ts";
import { useColours } from "../theme.tsx";
import { List } from "../widgets/list.tsx";
import { Line } from "../widgets/text.tsx";
import { useShownTicket } from "./shown.ts";
import type { TicketViewProps } from "./view.ts";

function ticketCount(count: number): string {
  return count === 1 ? "1 ticket" : `${count} tickets`;
}

/** A view's tickets as a plain list, under its name, its count and the selected ticket. */
export function ViewPlaceholder(
  props: TicketViewProps & { readonly name: string; readonly list: readonly TicketRecord[] },
) {
  const { name, list, tickets, selected, onSelect } = props;
  const colours = useColours();
  const cursor = cursorTicket(list, tickets, selected);
  useShownTicket(() => cursor ?? null);
  const at = selected === null ? undefined : rankPositions(tickets).get(selected);
  const chosen = at === undefined ? undefined : tickets[at];
  const summary = chosen === undefined ? "None" : `#${chosen.id} ${chosen.title}`;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Line fg={colours.mutedText}>
        {`${name}: ${ticketCount(list.length)}; selected: ${summary}`}
      </Line>
      <List
        items={list}
        itemKey={(ticket) => ticket.id}
        label={(ticket) => `#${ticket.id} ${ticket.title} (${ticket.status})`}
        cursor={cursor}
        onCursorChange={(key) => onSelect(Number(key))}
        empty="No tickets"
        focused={props.focused}
        onFocusRequest={props.onFocusRequest}
        active={props.active}
      />
    </box>
  );
}
