import { viewTickets } from "../state/tickets.ts";
import type { TicketViewProps } from "./view.ts";
import { ViewPlaceholder } from "./view-placeholder.tsx";

export function BacklogView(props: TicketViewProps) {
  return <ViewPlaceholder {...props} name="Backlog" list={viewTickets("backlog", props.tickets)} />;
}
