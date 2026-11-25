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
/** Active while focus is in the table view's filter field, over the field's own keys. */
export const TICKET_FILTER_LAYER = "field:ticket-filter" satisfies LayerId;

/** What the table view's commands do; false when there was nothing to do, so the key goes on. */
export interface TicketTableControl {
  focusFilter(): boolean;
  leaveFilter(): boolean;
  clearFilter(): boolean;
  hasFilter(): boolean;
  nextSort(): boolean;
  reverseSort(): boolean;
  hasSort(): boolean;
  /** Whether the filter leaves any row to move over. */
  hasRows(): boolean;
  /** Moves the table's cursor while the filter field has focus. */
  move(step: Step): boolean;
}

export const TICKET_TABLES: Controls<TicketTableControl> = createControls();

function onTable(run: (table: TicketTableControl) => boolean) {
  return (context: CommandContext): boolean | undefined => {
    const table = TICKET_TABLES.nearest(context.renderer);
    if (table === undefined) return false;
    return run(table) ? undefined : false;
  };
}

function tableHas(check: (table: TicketTableControl) => boolean) {
  return (context: CommandContext): boolean => {
    const table = TICKET_TABLES.nearest(context.renderer);
    return table !== undefined && check(table);
  };
}

export const TICKET_TABLE_COMMANDS: readonly CommandSpec[] = [
  {
    id: "ticket-table.filter",
    title: "Filter tickets",
    layer: TICKET_TABLE_LAYER,
    keys: ["/"],
    footer: { title: "Filter" },
    run: onTable((table) => table.focusFilter()),
  },
  {
    id: "ticket-table.clear-filter",
    title: "Clear filter",
    layer: TICKET_TABLE_LAYER,
    keys: ["escape"],
    available: tableHas((table) => table.hasFilter()),
    run: onTable((table) => table.clearFilter()),
  },
  {
    id: "ticket-table.next-sort",
    title: "Sort by next column",
    layer: TICKET_TABLE_LAYER,
    keys: ["o"],
    footer: { title: "Sort" },
    run: onTable((table) => table.nextSort()),
  },
  {
    id: "ticket-table.reverse-sort",
    title: "Reverse sort",
    layer: TICKET_TABLE_LAYER,
    keys: ["shift+o"],
    footer: { title: "Reverse" },
    available: tableHas((table) => table.hasSort()),
    run: onTable((table) => table.reverseSort()),
  },
  {
    id: "ticket-filter.leave",
    title: "Leave filter",
    layer: TICKET_FILTER_LAYER,
    keys: ["escape"],
    run: onTable((table) => table.leaveFilter()),
  },
  {
    id: "ticket-filter.up",
    title: "Previous ticket",
    layer: TICKET_FILTER_LAYER,
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: tableHas((table) => table.hasRows()),
    run: onTable((table) => table.move(-1)),
  },
  {
    id: "ticket-filter.down",
    title: "Next ticket",
    layer: TICKET_FILTER_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: tableHas((table) => table.hasRows()),
    run: onTable((table) => table.move(1)),
  },
];
