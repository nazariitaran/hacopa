import type { CliRenderer, Renderable } from "@opentui/core";
import type { CommandContext, CommandSpec, LayerId } from "../commands/registry.ts";

export type RowMove = "up" | "down" | "page-up" | "page-down" | "first" | "last";

/** What the row commands do to the focused list, tree or table. */
export interface RowsControl {
  move(to: RowMove): void;
  open(): void;
  close(): void;
}

const controls = new WeakMap<Renderable, RowsControl>();

/** Ties a widget's control to the box that takes focus; returns the function that unties it. */
export function registerRows(target: Renderable, control: RowsControl): () => void {
  controls.set(target, control);
  return () => {
    if (controls.get(target) === control) controls.delete(target);
  };
}

function focusedRows(renderer: CliRenderer): RowsControl | undefined {
  const focused = renderer.currentFocusedRenderable;
  return focused === null ? undefined : controls.get(focused);
}

/** The keys of a list, a tree and a table: each widget's layer is active while it has focus. */
export const ROWS_LAYER = "field:rows" satisfies LayerId;
/** The tree's own keys, over the row keys. */
export const TREE_LAYER = "field:tree" satisfies LayerId;

function onRows(run: (control: RowsControl) => void): (context: CommandContext) => void {
  return (context) => {
    const control = focusedRows(context.renderer);
    if (control !== undefined) run(control);
  };
}

function rowMove(id: string, title: string, key: string, to: RowMove): CommandSpec {
  return { id, title, layer: ROWS_LAYER, keys: [key], run: onRows((rows) => rows.move(to)) };
}

export const WIDGET_COMMANDS: readonly CommandSpec[] = [
  rowMove("rows.up", "Up", "up", "up"),
  rowMove("rows.down", "Down", "down", "down"),
  rowMove("rows.page-up", "Page up", "pageup", "page-up"),
  rowMove("rows.page-down", "Page down", "pagedown", "page-down"),
  rowMove("rows.first", "First", "home", "first"),
  rowMove("rows.last", "Last", "end", "last"),
  {
    id: "tree.open",
    title: "Open",
    layer: TREE_LAYER,
    keys: ["right"],
    run: onRows((rows) => rows.open()),
  },
  {
    id: "tree.close",
    title: "Close",
    layer: TREE_LAYER,
    keys: ["left"],
    run: onRows((rows) => rows.close()),
  },
];
