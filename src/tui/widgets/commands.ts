import type { CliRenderer, KeyEvent, Renderable } from "@opentui/core";
import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type FooterSpec,
  type LayerId,
} from "../commands/registry.ts";
import { type Controls, createControls } from "./controls.ts";

export type RowMove = "up" | "down" | "page-up" | "page-down" | "first" | "last";

/** What the row commands do to the focused list, tree or table. */
export interface RowsControl {
  /** False while there is no row, so the moves are not offered; unset, they always are. */
  hasRows?(): boolean;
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
/** Chips' sideways keys, over the row keys. */
export const CHIPS_LAYER = "field:chips" satisfies LayerId;
export const CHECKBOX_LAYER = "field:checkbox" satisfies LayerId;
export const BUTTON_LAYER = "field:button" satisfies LayerId;
export const TABS_LAYER = "field:tabs" satisfies LayerId;
/** A closed select's keys. */
export const SELECT_LAYER = "field:select" satisfies LayerId;
/** An open select's keys, over the row keys of its list. */
export const SELECT_LIST_LAYER = "field:select-list" satisfies LayerId;
/** Active while focus is anywhere in the form, below the focused field's own keys. */
export const FORM_LAYER = "field:form" satisfies LayerId;
/** Active while focus is anywhere in the dialog, below the focused button's own keys. */
export const DIALOG_LAYER = "field:dialog" satisfies LayerId;
/** A picker field's keys: it shows a value that something else picks. */
export const PICKER_FIELD_LAYER = "field:picker" satisfies LayerId;
/** Active while focus is anywhere in the palette, so its field keeps every key the palette leaves. */
export const PALETTE_LAYER = "field:palette" satisfies LayerId;
/** A palette's toggle, registered only by a palette that picks several items. */
export const PALETTE_TOGGLE_LAYER = "field:palette-toggle" satisfies LayerId;
/** A text editor's save and close, over its editing keys. */
export const TEXT_EDITOR_LAYER = "field:text-editor" satisfies LayerId;

/** Returns false when there was nothing to do, so the key goes on. */
type Act = () => boolean;
export type Step = 1 | -1;

export const CHECKBOXES: Controls<{ toggle(): void }> = createControls();
export const BUTTONS: Controls<{ press(): void; label(): string }> = createControls();
export const TABS: Controls<{ move(step: Step): boolean }> = createControls();
export const SELECTS: Controls<{ open: Act; step(step: Step): boolean }> = createControls();
export const SELECT_LISTS: Controls<{ choose(): void; close(): void }> = createControls();
export const FORMS: Controls<{
  move(step: Step): void;
  submit(): void;
  cancel(): void;
  /** False while the focused field saves as it changes, so there is nothing to save. */
  offersSave(): boolean;
  /** Whether `escape` leaves a screen whose fields save as they change, rather than cancels. */
  leaves(): boolean;
}> = createControls();
export const DIALOGS: Controls<{ move(step: Step): void; accept: Act; cancel(): void }> =
  createControls();
export const PALETTES: Controls<{
  /** Whether `enter` confirms what was picked rather than chooses one item. */
  confirms(): boolean;
  move(to: RowMove): boolean;
  choose: Act;
  toggle: Act;
  cancel(): void;
}> = createControls();
export const PICKER_FIELDS: Controls<{ open(): void }> = createControls();
export const TEXT_EDITORS: Controls<{ save(): void; close(): void }> = createControls();

/** With no rows to act on, the key goes on to the command below. */
function onRows(
  run: (control: RowsControl) => void,
): (context: CommandContext) => boolean | undefined {
  return (context) => {
    const control = focusedRows(context.renderer);
    if (control === undefined || control.hasRows?.() === false) return false;
    run(control);
    return undefined;
  };
}

/** Up and down share the footer's move hint; a page, the first and the last row show none. */
function moveFooter(to: RowMove): FooterSpec {
  return to === "up" || to === "down" ? FOOTER_MOVE : "hide";
}

/** No row key can act on a widget with no rows. */
function hasRows(context: CommandContext): boolean {
  return focusedRows(context.renderer)?.hasRows?.() !== false;
}

function rowMove(id: string, title: string, key: string, to: RowMove): CommandSpec {
  return {
    id,
    title,
    layer: ROWS_LAYER,
    keys: [key],
    footer: moveFooter(to),
    available: hasRows,
    run: onRows((rows) => rows.move(to)),
  };
}

/** Runs on the control of the focused widget, or of the nearest one around it. */
function on<C>(
  kind: Controls<C>,
  run: (control: C, context: CommandContext, key: KeyEvent | undefined) => unknown,
): (context: CommandContext, key?: KeyEvent) => boolean | undefined {
  return (context, key) => {
    const control = kind.nearest(context.renderer);
    if (control === undefined) return false;
    return run(control, context, key) === false ? false : undefined;
  };
}

/** An arrow key in a focused text field moves its cursor, not the dialog's focus. */
function arrowInField(context: CommandContext, key: KeyEvent | undefined): boolean {
  const arrow = key?.name === "left" || key?.name === "right";
  return arrow && context.renderer.currentFocusedEditor !== null;
}

function moveInDialog(step: Step) {
  return on(DIALOGS, (dialog, context, key) => {
    if (arrowInField(context, key)) return false;
    dialog.move(step);
    return true;
  });
}

function paletteMove(id: string, title: string, key: string, to: RowMove): CommandSpec {
  return {
    ...command(
      id,
      title,
      PALETTE_LAYER,
      [key],
      on(PALETTES, (palette) => palette.move(to)),
    ),
    footer: moveFooter(to),
  };
}

function command(
  id: string,
  title: string,
  layer: LayerId,
  keys: readonly string[],
  run: CommandSpec["run"],
  footer?: FooterSpec,
): CommandSpec {
  return { id, title, layer, keys, run, ...(footer === undefined ? {} : { footer }) };
}

export const WIDGET_COMMANDS: readonly CommandSpec[] = [
  rowMove("rows.up", "Up", "up", "up"),
  rowMove("rows.down", "Down", "down", "down"),
  rowMove("rows.page-up", "Page up", "pageup", "page-up"),
  rowMove("rows.page-down", "Page down", "pagedown", "page-down"),
  rowMove("rows.first", "First", "home", "first"),
  rowMove("rows.last", "Last", "end", "last"),
  {
    id: "chips.previous",
    title: "Previous item",
    layer: CHIPS_LAYER,
    keys: ["left"],
    footer: FOOTER_MOVE,
    available: hasRows,
    run: onRows((rows) => rows.move("up")),
  },
  {
    id: "chips.next",
    title: "Next item",
    layer: CHIPS_LAYER,
    keys: ["right"],
    footer: FOOTER_MOVE,
    available: hasRows,
    run: onRows((rows) => rows.move("down")),
  },
  {
    id: "tree.open",
    title: "Open",
    layer: TREE_LAYER,
    keys: ["right"],
    footer: FOOTER_MOVE,
    available: hasRows,
    run: onRows((rows) => rows.open()),
  },
  {
    id: "tree.close",
    title: "Close",
    layer: TREE_LAYER,
    keys: ["left"],
    footer: FOOTER_MOVE,
    available: hasRows,
    run: onRows((rows) => rows.close()),
  },
  command(
    "checkbox.toggle",
    "Toggle",
    CHECKBOX_LAYER,
    ["return", "space"],
    on(CHECKBOXES, (box) => box.toggle()),
  ),
  command(
    "button.press",
    "Press button",
    BUTTON_LAYER,
    ["return", "space"],
    on(BUTTONS, (button) => button.press()),
    { title: (context) => BUTTONS.nearest(context.renderer)?.label() ?? "Press button" },
  ),
  command(
    "tabs.previous",
    "Previous tab",
    TABS_LAYER,
    ["left"],
    on(TABS, (tabs) => tabs.move(-1)),
    { group: "tabs", title: "Switch tab" },
  ),
  command(
    "tabs.next",
    "Next tab",
    TABS_LAYER,
    ["right"],
    on(TABS, (tabs) => tabs.move(1)),
    { group: "tabs", title: "Switch tab" },
  ),
  command(
    "select.open",
    "Open the list",
    SELECT_LAYER,
    ["return", "space"],
    on(SELECTS, (select) => select.open()),
    { title: "Choose" },
  ),
  command(
    "select.previous",
    "Previous option",
    SELECT_LAYER,
    ["left"],
    on(SELECTS, (select) => select.step(-1)),
    { place: "move", group: "select-step", title: "Change" },
  ),
  command(
    "select.next",
    "Next option",
    SELECT_LAYER,
    ["right"],
    on(SELECTS, (select) => select.step(1)),
    { place: "move", group: "select-step", title: "Change" },
  ),
  command(
    "select.choose",
    "Choose",
    SELECT_LIST_LAYER,
    ["return"],
    on(SELECT_LISTS, (list) => list.choose()),
  ),
  command(
    "select.close",
    "Close",
    SELECT_LIST_LAYER,
    ["escape"],
    on(SELECT_LISTS, (list) => list.close()),
  ),
  command(
    "picker.open",
    "Choose",
    PICKER_FIELD_LAYER,
    ["return", "space"],
    on(PICKER_FIELDS, (field) => field.open()),
  ),
  command(
    "form.next",
    "Next field",
    FORM_LAYER,
    ["tab"],
    on(FORMS, (form) => form.move(1)),
    { title: "Next" },
  ),
  command(
    "form.previous",
    "Previous field",
    FORM_LAYER,
    ["shift+tab"],
    on(FORMS, (form) => form.move(-1)),
    { title: "Previous" },
  ),
  command(
    "form.submit",
    "Save",
    FORM_LAYER,
    ["mod+s"],
    on(FORMS, (form) => form.submit()),
    { when: (context) => FORMS.nearest(context.renderer)?.offersSave() !== false },
  ),
  command(
    "form.cancel",
    "Cancel",
    FORM_LAYER,
    ["escape"],
    on(FORMS, (form) => form.cancel()),
    {
      title: (context) => (FORMS.nearest(context.renderer)?.leaves() === true ? "Back" : "Cancel"),
    },
  ),
  command("dialog.next", "Next button", DIALOG_LAYER, ["tab", "right"], moveInDialog(1), {
    title: "Next",
  }),
  command(
    "dialog.previous",
    "Previous button",
    DIALOG_LAYER,
    ["shift+tab", "left"],
    moveInDialog(-1),
    { title: "Previous" },
  ),
  command(
    "dialog.accept",
    "Choose",
    DIALOG_LAYER,
    ["return"],
    on(DIALOGS, (dialog) => dialog.accept()),
  ),
  command(
    "dialog.cancel",
    "Cancel",
    DIALOG_LAYER,
    ["escape"],
    on(DIALOGS, (dialog) => dialog.cancel()),
  ),
  // The palette's field keeps `left`, `right`, `home` and `end`: no palette command takes them.
  paletteMove("palette.up", "Up", "up", "up"),
  paletteMove("palette.down", "Down", "down", "down"),
  paletteMove("palette.page-up", "Page up", "pageup", "page-up"),
  paletteMove("palette.page-down", "Page down", "pagedown", "page-down"),
  command(
    "palette.choose",
    "Choose",
    PALETTE_LAYER,
    ["return"],
    on(PALETTES, (palette) => palette.choose()),
    {
      title: (context) =>
        PALETTES.nearest(context.renderer)?.confirms() === true ? "Done" : "Choose",
    },
  ),
  command(
    "palette.toggle",
    "Toggle",
    PALETTE_TOGGLE_LAYER,
    ["tab"],
    on(PALETTES, (palette) => palette.toggle()),
  ),
  command(
    "palette.close",
    "Close",
    PALETTE_LAYER,
    ["escape"],
    on(PALETTES, (palette) => palette.cancel()),
  ),
  command(
    "editor.save",
    "Save",
    TEXT_EDITOR_LAYER,
    ["mod+s"],
    on(TEXT_EDITORS, (editor) => editor.save()),
  ),
  command(
    "editor.close",
    "Close the editor",
    TEXT_EDITOR_LAYER,
    ["escape"],
    on(TEXT_EDITORS, (editor) => editor.close()),
    { title: "Cancel" },
  ),
];
