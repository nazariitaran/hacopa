import { type FilterControl, filterCommands } from "../commands/filter-commands.ts";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";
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

export const TICKET_TABLES: Controls<TicketTableControl> = createControls();
export const TICKET_FILTERS: Controls<FilterControl> = createControls();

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
  ...filterCommands({
    names: {
      filter: { id: "ticket-table.filter", title: "Filter tickets" },
      clear: "ticket-table.clear-filter",
      leave: "ticket-filter.leave",
      up: { id: "ticket-filter.up", title: "Previous ticket" },
      down: { id: "ticket-filter.down", title: "Next ticket" },
    },
    listLayer: TICKET_VIEW_LAYER,
    filterLayer: TICKET_FILTER_LAYER,
    controls: TICKET_FILTERS,
  }),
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
];
