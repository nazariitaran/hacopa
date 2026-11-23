import { viewTickets } from "../state/tickets.ts";
import type { TicketViewProps } from "./view.ts";
import { ViewPlaceholder } from "./view-placeholder.tsx";

export function TableView(props: TicketViewProps) {
  return <ViewPlaceholder {...props} name="Table" list={viewTickets("table", props.tickets)} />;
}
