import type { ReactiveMatcher } from "@opentui/keymap";
import type { MilestoneRecord } from "../../core/entities/milestone.ts";
import type { StatusRecord } from "../../core/entities/status.ts";
import type { TicketRecord } from "../../core/entities/ticket.ts";

/**
 * What the Tickets page gives each of its views. A view also reports the ticket under its cursor
 * with `useShownTicket()`, which the page's commands act on.
 */
export interface TicketViewProps {
  /**
   * The open project's tickets in rank order: every one for the table, which filters its rows
   * itself, and the ones the page's filter matches for the board and the backlog.
   */
  readonly tickets: readonly TicketRecord[];
  /** The project's statuses, in status order. */
  readonly statuses: readonly StatusRecord[];
  /** The project's milestones, in milestone order. */
  readonly milestones: readonly MilestoneRecord[];
  /**
   * The selected ticket's id, shared by every view. A view whose list holds it puts its cursor on
   * it; one whose list does not shows its cursor where `cursorTicket()` says, and leaves the
   * selection alone until the user moves.
   */
  readonly selected: number | null;
  /** Makes the ticket the selection, when the user moves the cursor or clicks a ticket. */
  readonly onSelect: (id: number) => void;
  /** Opens the ticket, as `tickets.open` does, for a way of opening of the view's own. */
  readonly onOpen: (id: number) => void;
  /** Whether the view holds focus; it owns which of its parts has it. */
  readonly focused: boolean;
  /** A click in the view asks the page for focus. */
  readonly onFocusRequest: () => void;
  /** False while the page is not on top. */
  readonly active: ReactiveMatcher;
  /** Ticket ids changed by the last manual refresh. */
  readonly changedTickets?: ReadonlySet<number>;
}
