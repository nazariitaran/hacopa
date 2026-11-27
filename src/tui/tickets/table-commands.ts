import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type LayerId,
} from "../commands/registry.ts";
import type { Step } from "../widgets/commands.ts";
import { type Controls, createControls } from "../widgets/controls.ts";

/** Active while focus is in the table view's table, below the table's own row keys. */
export const TICKET_TABLE_LAYER = "field:ticket-table" satisfies LayerId;
/** Active while focus is in any view of the Tickets page, below the view's own keys. */
export const TICKET_VIEW_LAYER = "field:ticket-view" satisfies LayerId;
/** Active while focus is in the Tickets page's filter field, over the field's own keys. */
export const TICKET_FILTER_LAYER = "field:ticket-filter" satisfies LayerId;

/** What the table view's sort commands do; false when there was nothing to do. */
export interface TicketTableControl {
  nextSort(): boolean;
  reverseSort(): boolean;
  hasSort(): boolean;
}

/** What the Tickets page's filter commands do; false when there was nothing to do. */
export interface TicketFilterControl {
  focusFilter(): boolean;
  leaveFilter(): boolean;
  clearFilter(): boolean;
  hasFilter(): boolean;
  /** Whether the filter leaves any ticket in the view to move over. */
  hasRows(): boolean;
  /** Moves the view's cursor while the filter field has focus. */
  move(step: Step): boolean;
}

export const TICKET_TABLES: Controls<TicketTableControl> = createControls();
export const TICKET_FILTERS: Controls<TicketFilterControl> = createControls();

function on<C>(controls: Controls<C>, run: (control: C) => boolean) {
  return (context: CommandContext): boolean | undefined => {
    const control = controls.nearest(context.renderer);
    if (control === undefined) return false;
    return run(control) ? undefined : false;
  };
}

function has<C>(controls: Controls<C>, check: (control: C) => boolean) {
  return (context: CommandContext): boolean => {
    const control = controls.nearest(context.renderer);
    return control !== undefined && check(control);
  };
}

export const TICKET_TABLE_COMMANDS: readonly CommandSpec[] = [
  {
    id: "ticket-table.filter",
    title: "Filter tickets",
    layer: TICKET_VIEW_LAYER,
    keys: ["/"],
    footer: { title: "Filter" },
    run: on(TICKET_FILTERS, (filter) => filter.focusFilter()),
  },
  {
    id: "ticket-table.clear-filter",
    title: "Clear filter",
    layer: TICKET_VIEW_LAYER,
    keys: ["escape"],
    available: has(TICKET_FILTERS, (filter) => filter.hasFilter()),
    run: on(TICKET_FILTERS, (filter) => filter.clearFilter()),
  },
  {
    id: "ticket-table.next-sort",
    title: "Sort by next column",
    layer: TICKET_TABLE_LAYER,
    keys: ["o"],
    footer: { title: "Sort" },
    run: on(TICKET_TABLES, (table) => table.nextSort()),
  },
  {
    id: "ticket-table.reverse-sort",
    title: "Reverse sort",
    layer: TICKET_TABLE_LAYER,
    keys: ["shift+o"],
    footer: { title: "Reverse" },
    available: has(TICKET_TABLES, (table) => table.hasSort()),
    run: on(TICKET_TABLES, (table) => table.reverseSort()),
  },
  {
    id: "ticket-filter.leave",
    title: "Leave filter",
    layer: TICKET_FILTER_LAYER,
    keys: ["escape"],
    run: on(TICKET_FILTERS, (filter) => filter.leaveFilter()),
  },
  {
    id: "ticket-filter.up",
    title: "Previous ticket",
    layer: TICKET_FILTER_LAYER,
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: has(TICKET_FILTERS, (filter) => filter.hasRows()),
    run: on(TICKET_FILTERS, (filter) => filter.move(-1)),
  },
  {
    id: "ticket-filter.down",
    title: "Next ticket",
    layer: TICKET_FILTER_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: has(TICKET_FILTERS, (filter) => filter.hasRows()),
    run: on(TICKET_FILTERS, (filter) => filter.move(1)),
  },
];
