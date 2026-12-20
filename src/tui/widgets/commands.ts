import type { CliRenderer, KeyEvent, Renderable } from "@opentui/core";
import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type FooterSpec,
  type LayerId,
} from "../commands/registry.ts";
import { type Controls, createControls } from "./controls.ts";
import type { FormField } from "./form.tsx";

export type RowMove = "up" | "down" | "page-up" | "page-down" | "first" | "last";

/**
 * What the row commands do to the focused list, tree or table. An action that returns false had
 * nothing to do, as a move past the first or the last row, so its key goes on to the part around.
 */
export interface RowsControl {
  /** False while there is no row, so the moves are not offered; unset, they always are. */
  hasRows?(): boolean;
  move(to: RowMove): boolean | undefined;
  open(): boolean | undefined;
  close(): boolean | undefined;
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
/** What has focus in a form: a field's kind, or a button. */
export type FormStopKind = FormField["kind"] | "button";

export const FORMS: Controls<{
  /** Moves focus by `step`; with `wrap` false it stops at the ends and returns false there. */
  move(step: Step, wrap?: boolean): boolean;
  /** What has focus, if anything. */
  focusedKind(): FormStopKind | undefined;
  /** Whether there is a stop past the focused one by `step`. */
  canMove(step: Step): boolean;
  /** Moves focus to the next button by `step`, if there is one; false otherwise. */
  moveButton(step: Step): boolean;
  /** Whether focus is on a button with another past it by `step`. */
  canMoveButton(step: Step): boolean;
  submit(): void;
  cancel(): void;
  /** False while the focused field saves as it changes, so there is nothing to save. */
  offersSave(): boolean;
  /** Whether `escape` leaves a screen whose fields save as they change, rather than cancels. */
  leaves(): boolean;
}> = createControls();
export const DIALOGS: Controls<{
  /** Moves focus by `step`; with `wrap` false it stops at the ends. */
  move(step: Step, wrap?: boolean): void;
  accept: Act;
  cancel(): void;
}> = createControls();
export const PALETTES: Controls<{
  /** Whether `enter` picks or drops an item and leaves the palette open. */
  picksSeveral(): boolean;
  move(to: RowMove): boolean;
  choose: Act;
  toggle: Act;
  close(): void;
}> = createControls();
export const PICKER_FIELDS: Controls<{ open(): void }> = createControls();
export const TEXT_EDITORS: Controls<{ save(): void; close(): void }> = createControls();

/** With no rows to act on, or nothing for the action to do, the key goes on to the command below. */
function onRows(
  run: (control: RowsControl) => boolean | undefined,
): (context: CommandContext) => boolean | undefined {
  return (context) => {
    const control = focusedRows(context.renderer);
    if (control === undefined || control.hasRows?.() === false) return false;
    return run(control) === false ? false : undefined;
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

/**
 * Whether an arrow key moves the cursor of the focused text field rather than focus: `left` and
 * `right` always do, `up` and `down` until the cursor is on the field's first or last row.
 */
export function arrowInField(context: CommandContext, key: KeyEvent | undefined): boolean {
  const field = context.renderer.currentFocusedEditor;
  if (field === null || key === undefined) return false;
  const row = field.scrollY + field.visualCursor.visualRow;
  switch (key.name) {
    case "left":
    case "right":
      return true;
    case "up":
      return row > 0;
    case "down":
      // The renderable's own count is of the rows in view only.
      return row < field.editorView.getTotalVirtualLineCount() - 1;
    default:
      return false;
  }
}

/** `tab` wraps at the ends; an arrow stops there. */
function isArrow(key: KeyEvent | undefined): boolean {
  return key !== undefined && ["up", "down", "left", "right"].includes(key.name);
}

function moveInDialog(step: Step) {
  return on(DIALOGS, (dialog, context, key) => {
    if (arrowInField(context, key)) return false;
    dialog.move(step, !isArrow(key));
    return true;
  });
}

/**
 * `up` and `down` walk the stops; a text area keeps them while it can. Past an end the key goes on
 * to the part around the form, unless a text field has focus: the page's keys are off while one has.
 */
function stepInForm(step: Step) {
  return on(FORMS, (form, context, key) => {
    if (arrowInField(context, key)) return false;
    return form.move(step, false) || context.renderer.currentFocusedEditor !== null;
  });
}

/**
 * `left` and `right` walk the buttons; a select that has no option past its end keeps them, so they
 * do not leave the form. On any other field they are the field's, or go on to the part around.
 */
function sideInForm(step: Step) {
  return on(FORMS, (form) => {
    const kind = form.focusedKind();
    if (kind === "select") return true;
    if (kind !== "button") return false;
    form.moveButton(step);
    return true;
  });
}

function canStepInForm(step: Step) {
  return (context: CommandContext): boolean =>
    FORMS.nearest(context.renderer)?.canMove(step) === true;
}

function canSideInForm(step: Step) {
  return (context: CommandContext): boolean =>
    FORMS.nearest(context.renderer)?.canMoveButton(step) === true;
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
  {
    id: "form.up",
    title: "Previous field",
    layer: FORM_LAYER,
    keys: ["up"],
    footer: FOOTER_MOVE,
    available: canStepInForm(-1),
    run: stepInForm(-1),
  },
  {
    id: "form.down",
    title: "Next field",
    layer: FORM_LAYER,
    keys: ["down"],
    footer: FOOTER_MOVE,
    available: canStepInForm(1),
    run: stepInForm(1),
  },
  {
    id: "form.left",
    title: "Previous button",
    layer: FORM_LAYER,
    keys: ["left"],
    // The move hint shows every key of its group, and these act only between buttons.
    footer: "hide",
    available: canSideInForm(-1),
    run: sideInForm(-1),
  },
  {
    id: "form.right",
    title: "Next button",
    layer: FORM_LAYER,
    keys: ["right"],
    footer: "hide",
    available: canSideInForm(1),
    run: sideInForm(1),
  },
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
  command("dialog.next", "Next button", DIALOG_LAYER, ["tab", "right", "down"], moveInDialog(1), {
    title: "Next",
  }),
  command(
    "dialog.previous",
    "Previous button",
    DIALOG_LAYER,
    ["shift+tab", "left", "up"],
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
        PALETTES.nearest(context.renderer)?.picksSeveral() === true ? "Toggle" : "Choose",
    },
  ),
  {
    ...command(
      "palette.toggle",
      "Toggle",
      PALETTE_TOGGLE_LAYER,
      ["tab"],
      on(PALETTES, (palette) => palette.toggle()),
    ),
    footer: "hide",
  },
  command(
    "palette.close",
    "Close",
    PALETTE_LAYER,
    ["escape"],
    on(PALETTES, (palette) => palette.close()),
    {
      title: (context) =>
        PALETTES.nearest(context.renderer)?.picksSeveral() === true ? "Done" : "Close",
    },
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
