import { viewTickets } from "../state/tickets.ts";
import type { TicketViewProps } from "./view.ts";
import { ViewPlaceholder } from "./view-placeholder.tsx";

export function BoardView(props: TicketViewProps) {
  return <ViewPlaceholder {...props} name="Board" list={viewTickets("board", props.tickets)} />;
}
