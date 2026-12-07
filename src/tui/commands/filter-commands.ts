import type { Step } from "../widgets/commands.ts";
import type { Controls } from "../widgets/controls.ts";
import { type CommandContext, type CommandSpec, FOOTER_MOVE, type LayerId } from "./registry.ts";

/** What the commands of a page's filter row do; false when there was nothing to do. */
export interface FilterControl {
  focusFilter(): boolean;
  leaveFilter(): boolean;
  clearFilter(): boolean;
  hasFilter(): boolean;
  /** Whether the filter leaves any row to move over. */
  hasRows(): boolean;
  /** Moves the list's cursor while the filter field has focus. */
  move(step: Step): boolean;
}

/** What a page tells `filterControl()` about its filter and its list, read as a command runs. */
export interface FilterPart {
  /** Whether the filter field has focus. */
  inFilter(): boolean;
  /** Gives the filter field focus, or the list when `false`. */
  focus(inFilter: boolean): void;
  query(): string;
  setQuery(query: string): void;
  /** The rows the filter leaves. */
  rows(): number;
  /** Moves the list's cursor by `step` over those rows; false when there are none. */
  move(step: Step): boolean;
}

export function filterControl(part: FilterPart): FilterControl {
  return {
    focusFilter() {
      if (part.inFilter()) return false;
      part.focus(true);
      return true;
    },
    leaveFilter() {
      if (!part.inFilter()) return false;
      part.focus(false);
      return true;
    },
    hasFilter: () => part.query() !== "",
    clearFilter() {
      if (part.query() === "") return false;
      part.setQuery("");
      return true;
    },
    hasRows: () => part.rows() > 0,
    move: (step) => part.move(step),
  };
}

/** The ids and titles of one page's filter commands; an id never changes once shipped. */
export interface FilterCommandNames {
  readonly filter: { readonly id: string; readonly title: string };
  readonly clear: string;
  readonly leave: string;
  readonly up: { readonly id: string; readonly title: string };
  readonly down: { readonly id: string; readonly title: string };
}

/** The usual names: `<prefix>.filter`, `<prefix>.clear-filter` and so on. */
export function filterCommandNames(
  prefix: string,
  noun: readonly [singular: string, plural: string],
): FilterCommandNames {
  return {
    filter: { id: `${prefix}.filter`, title: `Filter ${noun[1]}` },
    clear: `${prefix}.clear-filter`,
    leave: `${prefix}.leave-filter`,
    up: { id: `${prefix}.filter-up`, title: `Previous ${noun[0]}` },
    down: { id: `${prefix}.filter-down`, title: `Next ${noun[0]}` },
  };
}

/**
 * A page's filter commands: `/` focuses the field and `escape` clears the filter from the list's
 * layer; in the field's layer `escape` leaves it, and `up` and `down` move the list's cursor.
 */
export function filterCommands(options: {
  readonly names: FilterCommandNames;
  /** Active while focus is in the list, below the list's own keys. */
  readonly listLayer: LayerId;
  /** Active while focus is in the filter field, over the field's own keys. */
  readonly filterLayer: LayerId;
  readonly controls: Controls<FilterControl>;
}): readonly CommandSpec[] {
  const { names, listLayer, filterLayer, controls } = options;
  const on = (run: (control: FilterControl) => boolean) => {
    return (context: CommandContext): boolean | undefined => {
      const control = controls.nearest(context.renderer);
      if (control === undefined) return false;
      return run(control) ? undefined : false;
    };
  };
  const has = (check: (control: FilterControl) => boolean) => {
    return (context: CommandContext): boolean => {
      const control = controls.nearest(context.renderer);
      return control !== undefined && check(control);
    };
  };
  return [
    {
      id: names.filter.id,
      title: names.filter.title,
      layer: listLayer,
      keys: ["/"],
      footer: { title: "Filter" },
      run: on((filter) => filter.focusFilter()),
    },
    {
      id: names.clear,
      title: "Clear filter",
      layer: listLayer,
      keys: ["escape"],
      available: has((filter) => filter.hasFilter()),
      run: on((filter) => filter.clearFilter()),
    },
    {
      id: names.leave,
      title: "Leave filter",
      layer: filterLayer,
      keys: ["escape"],
      run: on((filter) => filter.leaveFilter()),
    },
    {
      id: names.up.id,
      title: names.up.title,
      layer: filterLayer,
      keys: ["up"],
      footer: FOOTER_MOVE,
      available: has((filter) => filter.hasRows()),
      run: on((filter) => filter.move(-1)),
    },
    {
      id: names.down.id,
      title: names.down.title,
      layer: filterLayer,
      keys: ["down"],
      footer: FOOTER_MOVE,
      available: has((filter) => filter.hasRows()),
      run: on((filter) => filter.move(1)),
    },
  ];
}
