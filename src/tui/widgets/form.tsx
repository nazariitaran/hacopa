import { type BoxRenderable, isEditBufferRenderable, type Renderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { Button } from "./button.tsx";
import { Checkbox } from "./checkbox.tsx";
import { FORM_LAYER, FORMS, type Step } from "./commands.ts";
import { useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import { PickerField } from "./picker-field.tsx";
import { SectionTitle } from "./section-title.tsx";
import { Select, type SelectOption } from "./select.tsx";
import { Line, Text } from "./text.tsx";
import { TextArea, TextField } from "./text-field.tsx";

export type FormValue = string | boolean;
export type FormValues = Readonly<Record<string, FormValue>>;

interface FieldBase {
  /** Names the field's value in the form's values. */
  readonly key: string;
  readonly label: string;
}

export type FormField =
  | (FieldBase & { readonly kind: "text"; readonly placeholder?: string })
  | (FieldBase & {
      readonly kind: "textarea";
      readonly placeholder?: string;
      readonly height?: number;
    })
  | (FieldBase & {
      readonly kind: "checkbox";
      /** Beside the box, where a label placed before the field would say it twice; the label by default. */
      readonly text?: string;
    })
  | (FieldBase & {
      readonly kind: "select";
      readonly options: readonly SelectOption[];
      readonly placeholder?: string;
    })
  | (FieldBase & {
      readonly kind: "picker";
      /** What the field shows for its value. */
      readonly describe: (value: string) => string;
      /**
       * `enter`, `space` or a click: pick a new value, then hand it to `change`, which changes the
       * field as typing changes a text field.
       */
      readonly onOpen: (value: string, change: (next: string) => void) => void;
    });

export interface PartOptions {
  /** The label stands before the field, in this many cells, instead of on the row above. */
  readonly labelWidth?: number;
  /** The label is a section's heading. */
  readonly heading?: boolean;
  /** A text area takes the rows its column has left. */
  readonly grow?: boolean;
  /** Drawn between the label and the field. */
  readonly above?: ReactNode;
  /** Drawn under the field and its message. */
  readonly below?: ReactNode;
  /** With `labelWidth`, the field beside the label is at most this wide. */
  readonly fieldWidth?: number;
  /** With `labelWidth`, drawn on the field's row after it, one cell away. */
  readonly after?: ReactNode;
}

/** What `arrange` places. */
export interface FormSlots {
  /** A field with its label and message; each field is placed once. */
  readonly field: (key: string, options?: PartOptions) => ReactNode;
  readonly buttons: ReactNode;
  /**
   * The focused field's key. The boxes around it need a `zIndex` over their siblings, so an open
   * select's list covers them.
   */
  readonly focusedKey: string | undefined;
}

export interface FormProps {
  readonly fields: readonly FormField[];
  /** The caller's; the form reports each change through `onChange`. */
  readonly values: FormValues;
  readonly onChange: (key: string, value: FormValue) => void;
  /**
   * A message under each field that has one, wrapped to the form's width; an empty one is none. A
   * field's message goes once the field changes, until the next submit or until the caller gives the
   * field another message. Messages that say something new, and the first messages given after a
   * submit, move focus to the first field that has one.
   */
  readonly messages?: Readonly<Record<string, string>>;
  /** `mod+s` in any field, `enter` in a one-line field, or the submit button. */
  readonly onSubmit: (values: FormValues, changed: boolean) => void;
  /** `escape`, or the cancel button. */
  readonly onCancel: (changed: boolean) => void;
  /** A button after the fields, when given; so is `cancelLabel`. */
  readonly submitLabel?: string;
  readonly cancelLabel?: string;
  /** The buttons sit at the right, a line below the fields, as in every dialog. */
  readonly dialogButtons?: boolean;
  /** Whether the form holds focus at all; it gives it to one of its fields. */
  readonly focused?: boolean;
  /** A click on a field focuses it within the form, and asks the caller for focus. */
  readonly onFocusRequest?: () => void;
  readonly active?: ReactiveMatcher;
  /** Focus left the field: by a key, a click on another field, or the form losing focus. */
  readonly onFieldLeave?: (key: string) => void;
  /**
   * Given, `tab` on the last stop and `shift+tab` on the first hand focus back to the caller with
   * the step instead of wrapping, so the form can be one part of a page.
   */
  readonly onPassFocus?: (step: Step) => void;
  /**
   * Where focus lands when the form takes it again: the first stop for 1, the last for -1. Unset,
   * it returns to the stop it had, or to the one a click chose.
   */
  readonly entry?: Step;
  /**
   * Its selects and checkboxes save as they change and `escape` leaves the screen, as in Settings:
   * the footer offers no Save on them, and calls `escape` Back.
   */
  readonly savesAtOnce?: boolean;
  /**
   * Places the fields and the buttons in a layout of the caller's, which fits the room it has: the
   * form then scrolls nothing. `tab` still walks the fields in the order of `fields`.
   */
  readonly arrange?: (slots: FormSlots) => ReactNode;
  /** With `arrange`, the form is as tall as its layout instead of filling the room it is given. */
  readonly fit?: boolean;
}

/** The value a field shows when the values leave it out. */
function emptyValue(field: FormField): FormValue {
  return field.kind === "checkbox" ? false : "";
}

/**
 * Whether any field's value differs from the one the form was opened with; a field the values leave
 * out has its kind's empty value.
 */
export function formChanged(
  fields: readonly FormField[],
  opened: FormValues,
  values: FormValues,
): boolean {
  return fields.some(
    (field) =>
      (opened[field.key] ?? emptyValue(field)) !== (values[field.key] ?? emptyValue(field)),
  );
}

type Stop = { readonly field: FormField } | { readonly button: "submit" | "cancel" };

function stopsOf(props: FormProps): Stop[] {
  const stops: Stop[] = props.fields.map((field) => ({ field }));
  if (props.submitLabel !== undefined) stops.push({ button: "submit" });
  if (props.cancelLabel !== undefined) stops.push({ button: "cancel" });
  return stops;
}

function stopKey(stop: Stop): string {
  return "button" in stop ? `button:${stop.button}` : `field:${stop.field.key}`;
}

const NO_MESSAGES: Readonly<Record<string, string>> = {};

/** The row of a field's focused text area cursor, from the top of the field's box. */
function caretRow(part: Renderable): number | undefined {
  for (const child of part.getChildren()) {
    if (isEditBufferRenderable(child) && child.focused) {
      const { top, height } = child.getLayout();
      // The text area scrolls its cursor into its own rows on the frame after a move.
      return top + Math.max(0, Math.min(child.visualCursor.visualRow, height - 1));
    }
    const nested = caretRow(child);
    if (nested !== undefined) return child.getLayout().top + nested;
  }
  return undefined;
}

function messageOf(messages: Readonly<Record<string, string>>, key: string): string | undefined {
  const message = messages[key];
  return message === "" ? undefined : message;
}

/** The kinds of field whose value is typed, and saved only when the form is. */
const TYPED: ReadonlySet<FormField["kind"]> = new Set(["text", "textarea"]);

/** The cue under a form whose fields go on below what it shows. */
export const MORE_BELOW = "↓ More below";

/**
 * Fields in order with one focused, which `tab` and `shift+tab` move, wrapping at the ends; `tab`
 * also leaves a text area. `up` and `down` move too and stop at the ends, a text area keeping them
 * until its cursor is on its first or last row; `left` and `right` move between the buttons. The
 * renderer moves no focus on a click, so a click on a field focuses it through the form's state. A
 * form given less height than its fields take scrolls them as little as it takes to show the
 * focused one.
 */
export function Form(props: FormProps) {
  const { fields, values, messages = NO_MESSAGES, focused = true, active } = props;
  if (fields.length === 0 && props.submitLabel === undefined && props.cancelLabel === undefined) {
    throw new Error("a form needs a field or a button, or it could never take focus");
  }
  const colours = useColours();
  const target = useRef<BoxRenderable | null>(null);
  const body = useRef<BoxRenderable | null>(null);
  const [opened] = useState(values);
  const stops = stopsOf(props);
  const [at, setShownAt] = useState(0);
  // The stop a key handler moves from, which two keys between frames must both see.
  const atNow = useRef(0);
  const setAt = useCallback((index: number) => {
    atNow.current = index;
    setShownAt(index);
  }, []);
  const current = Math.min(at, stops.length - 1);
  // The fields changed since the last submit, whose messages are hidden.
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());

  // Focus that comes back lands where `entry` says, before any frame shows the old stop.
  const [hadFocus, setHadFocus] = useState(focused);
  if (focused !== hadFocus) {
    setHadFocus(focused);
    if (focused && props.entry !== undefined) {
      setAt(props.entry === 1 ? 0 : Math.max(0, stops.length - 1));
    }
  }

  // Fields given in another order, as by a layout that changes with the screen, keep focus where it is.
  const order = stops.map(stopKey);
  const [lastOrder, setLastOrder] = useState(order);
  if (order.join("\n") !== lastOrder.join("\n")) {
    setLastOrder(order);
    const moved = order.indexOf(lastOrder[atNow.current] ?? "");
    if (moved >= 0 && moved !== atNow.current) setAt(moved);
  }

  const latest = useLatest({ props, stops, opened });
  // Set by a submit until the messages it brings back arrive.
  const submitted = useRef(false);
  const control = useMemo(
    () => ({
      move(step: Step, wrap = true) {
        const { stops: all, props: now } = latest.current;
        const count = all.length;
        if (count === 0) return false;
        const from = Math.min(atNow.current, count - 1);
        const to = from + step;
        const past = to < 0 || to >= count;
        if (past && !wrap) return false;
        if (past && now.onPassFocus !== undefined) now.onPassFocus(step);
        else setAt((to + count) % count);
        return true;
      },
      focusedKind() {
        const { stops: all } = latest.current;
        const stop = all[Math.min(atNow.current, all.length - 1)];
        if (stop === undefined) return undefined;
        return "button" in stop ? "button" : stop.field.kind;
      },
      canMove(step: Step) {
        const { stops: all } = latest.current;
        const to = Math.min(atNow.current, all.length - 1) + step;
        return to >= 0 && to < all.length;
      },
      moveButton(step: Step) {
        const { stops: all } = latest.current;
        const to = Math.min(atNow.current, all.length - 1) + step;
        const stop = all[to];
        if (stop === undefined || !("button" in stop)) return false;
        setAt(to);
        return true;
      },
      canMoveButton(step: Step) {
        const { stops: all } = latest.current;
        const from = Math.min(atNow.current, all.length - 1);
        const here = all[from];
        const next = all[from + step];
        return here !== undefined && "button" in here && next !== undefined && "button" in next;
      },
      submit() {
        const { props: now, opened: first } = latest.current;
        setEdited(new Set());
        submitted.current = true;
        now.onSubmit(now.values, formChanged(now.fields, first, now.values));
      },
      cancel() {
        const { props: now, opened: first } = latest.current;
        now.onCancel(formChanged(now.fields, first, now.values));
      },
      offersSave() {
        const { props: now, stops: all } = latest.current;
        if (now.savesAtOnce !== true) return true;
        const stop = all[Math.min(atNow.current, all.length - 1)];
        return stop !== undefined && "field" in stop && TYPED.has(stop.field.kind);
      },
      leaves: () => latest.current.props.savesAtOnce === true,
    }),
    [latest, setAt],
  );
  useControl(FORMS, target, control);
  useCommandLayer(FORM_LAYER, { target, within: true, ...given({ active }) });

  const stop = stops[current];
  const focusedField =
    focused && stop !== undefined && "field" in stop ? stop.field.key : undefined;
  const focusedArea =
    focused && stop !== undefined && "field" in stop && stop.field.kind === "textarea";
  const lastFocusedField = useRef(focusedField);
  useLayoutEffect(() => {
    const left = lastFocusedField.current;
    lastFocusedField.current = focusedField;
    if (left !== undefined && left !== focusedField) latest.current.props.onFieldLeave?.(left);
  }, [focusedField, latest]);

  // What the messages say, by field key: a caller that builds the object on every render, or a field
  // that comes or goes, moves no focus.
  const said = JSON.stringify(
    Object.entries(messages)
      .filter(([, message]) => message !== "")
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );
  const lastSaid = useRef("[]");
  const lastMessages = useRef(NO_MESSAGES);
  useLayoutEffect(() => {
    const before = lastMessages.current;
    lastMessages.current = messages;
    const renewed = fields
      .map((field) => field.key)
      .filter((key) => {
        const message = messageOf(messages, key);
        return message !== undefined && message !== messageOf(before, key);
      });
    if (renewed.length > 0) {
      setEdited((was) => new Set([...was].filter((key) => !renewed.includes(key))));
    }
    const isNew = said !== lastSaid.current;
    lastSaid.current = said;
    const answersSubmit = submitted.current;
    submitted.current = false;
    if (!isNew && !answersSubmit) return;
    const first = fields.findIndex((field) => messageOf(messages, field.key) !== undefined);
    if (first >= 0) setAt(first);
  }, [messages, said, fields, setAt]);

  // The rows scrolled off above the viewport, whether the fields overflow it, and whether some lie
  // below it. A form that fits clips nothing, so an open select's list can reach past its last field.
  const [scroll, setScroll] = useState({ top: 0, overflows: false, below: false });
  const shownScroll = useRef(scroll);
  const follow = useCallback(
    (at: number) => {
      const box = target.current;
      const content = body.current;
      if (box === null || content === null) return;
      // A renderable's own size and place can lag its layout inside a size change; its layout does not.
      // The form's own box is measured, not the fields' clip, whose height the cue changes.
      const room = box.getLayout().height;
      const total = content.getLayout().height;
      // Before the first layout the sizes are not numbers.
      if (!(room > 0) || !(total >= 0)) return;
      const { stops: all, props: now } = latest.current;
      const index = Math.min(at, all.length - 1);
      // The buttons share the row after the fields.
      const part = content.getChildren()[Math.min(index, now.fields.length)];
      /** The rows scrolled off when `rows` rows show the fields. */
      const placed = (rows: number): number => {
        let top = shownScroll.current.top;
        if ((now.focused ?? true) && part !== undefined) {
          const { top: from, height } = part.getLayout();
          const to = from + height;
          if (to > top + rows) top = to - rows;
          if (from < top) top = from;
          // A part taller than the room shows as much of its top as keeps the cursor in view.
          const caret = height > rows ? caretRow(part) : undefined;
          if (caret !== undefined && from + caret >= top + rows) top = from + caret - rows + 1;
          top = Math.max(0, Math.min(top, total - rows));
          // The top row is a field's first, so no label scrolls off while its field shows: the
          // field the top row cuts shows whole if the focused part still fits, else goes, which
          // can leave empty rows after the last.
          if (height <= rows) {
            const starts = content.getChildren().map((child) => child.getLayout().top);
            const cut = starts.findLast((start) => start <= top);
            const next = starts.find((start) => start > top);
            if (cut !== undefined && to <= cut + rows) top = cut;
            else if (next !== undefined && next <= from) top = next;
          }
          return top;
        }
        return Math.max(0, Math.min(top, total - rows));
      };
      const overflows = total > room;
      let top = placed(room);
      // The cue takes the last row, so the fields are placed again in one row less.
      let below = overflows && top + room < total && room > 1;
      if (below) {
        top = placed(room - 1);
        below = top + room - 1 < total;
      }
      const was = shownScroll.current;
      if (top === was.top && overflows === was.overflows && below === was.below) return;
      shownScroll.current = { top, overflows, below };
      setScroll(shownScroll.current);
    },
    [latest],
  );
  // The layout a focus move reads is the last frame's, which a move leaves as it was; a change of
  // size, as a message under a field, follows again once it is laid out.
  useLayoutEffect(() => {
    if (focused) follow(current);
  }, [current, focused, follow]);
  const refollow = useCallback(() => follow(atNow.current), [follow]);

  const focusStop = (index: number) => {
    setAt(index);
    latest.current.props.onFocusRequest?.();
  };

  const change = (key: string, value: FormValue) => {
    setEdited((was) => (was.has(key) ? was : new Set([...was, key])));
    latest.current.props.onChange(key, value);
  };

  const fieldOf = (
    field: FormField,
    isFocused: boolean,
    focusHere: () => void,
    grow = false,
  ): ReactNode => {
    const value = values[field.key];
    const text = typeof value === "string" ? value : "";
    const common = { focused: isFocused, onFocusRequest: focusHere, ...given({ active }) };
    switch (field.kind) {
      case "text":
        return (
          <TextField
            {...common}
            value={text}
            onChange={(next) => change(field.key, next)}
            onSubmit={() => control.submit()}
            {...given({ placeholder: field.placeholder })}
          />
        );
      case "textarea":
        return (
          <TextArea
            {...common}
            value={text}
            onChange={(next) => change(field.key, next)}
            {...given({ placeholder: field.placeholder, height: field.height })}
            grow={grow}
          />
        );
      case "checkbox":
        return (
          <Checkbox
            {...common}
            label={field.text ?? field.label}
            checked={value === true}
            onChange={(next) => change(field.key, next)}
          />
        );
      case "select":
        return (
          <Select
            {...common}
            options={field.options}
            value={text}
            onChange={(next) => change(field.key, next)}
            {...given({ placeholder: field.placeholder })}
          />
        );
      case "picker":
        return (
          <PickerField
            {...common}
            text={field.describe(text)}
            onOpen={() => field.onOpen(text, (next) => change(field.key, next))}
          />
        );
    }
  };

  const buttons: ReactNode[] = [];
  stops.forEach((stop, index) => {
    if (!("button" in stop)) return;
    const label = stop.button === "submit" ? props.submitLabel : props.cancelLabel;
    buttons.push(
      <Button
        key={stop.button}
        label={label ?? ""}
        focused={focused && index === current}
        onFocusRequest={() => focusStop(index)}
        onPress={stop.button === "submit" ? control.submit : control.cancel}
        {...given({ active })}
      />,
    );
  });

  if (props.arrange !== undefined) {
    const place = (key: string, options: PartOptions = {}): ReactNode => {
      const index = fields.findIndex((field) => field.key === key);
      const field = fields[index];
      if (field === undefined) throw new Error(`the form has no field ${key}`);
      const isFocused = focused && index === current;
      const message = edited.has(key) ? undefined : messageOf(messages, key);
      const { labelWidth, heading = false, grow = false } = options;
      const control = fieldOf(field, isFocused, () => focusStop(index), grow);
      const labelColour = isFocused ? colours.focus : colours.mutedText;
      const column = grow
        ? // The heading and one row of the field, so spacers give way before it does.
          { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: heading ? 2 : 1 }
        : { flexShrink: 0 };
      return (
        <box flexDirection="column" {...column} zIndex={isFocused ? 1 : 0}>
          {heading ? <SectionTitle title={field.label} focused={isFocused} /> : null}
          {options.above}
          {labelWidth === undefined ? (
            <>
              {heading ? null : <Line fg={labelColour}>{field.label}</Line>}
              {control}
            </>
          ) : (
            // Raised over what comes under it, so an open select's list covers it.
            <box flexDirection="row" flexShrink={0} zIndex={isFocused ? 1 : 0}>
              <Line width={labelWidth} fg={labelColour}>
                {field.label}
              </Line>
              <box
                flexDirection="column"
                flexGrow={1}
                flexBasis={0}
                minWidth={0}
                zIndex={isFocused ? 1 : 0}
                {...given({ maxWidth: options.fieldWidth })}
              >
                {control}
              </box>
              {options.after === undefined ? null : (
                <box flexDirection="row" flexShrink={0} marginLeft={1}>
                  {options.after}
                </box>
              )}
            </box>
          )}
          {message === undefined ? null : <Text fg={colours.error}>{message}</Text>}
          {options.below}
        </box>
      );
    };
    return (
      <box
        ref={target}
        flexDirection="column"
        {...(props.fit === true ? { flexShrink: 0 } : { flexGrow: 1, flexBasis: 0, minHeight: 0 })}
      >
        {props.arrange({
          field: place,
          focusedKey: focusedField,
          buttons: (
            <box flexDirection="row" height={1} flexShrink={0} gap={1}>
              {buttons}
            </box>
          ),
        })}
      </box>
    );
  }

  return (
    <box
      ref={target}
      flexDirection="column"
      flexShrink={1}
      overflow={scroll.overflows ? "hidden" : "visible"}
      onSizeChange={refollow}
    >
      <box
        flexDirection="column"
        flexShrink={1}
        overflow={scroll.overflows ? "hidden" : "visible"}
        onSizeChange={refollow}
      >
        <box
          ref={body}
          flexDirection="column"
          flexShrink={0}
          top={-scroll.top}
          onSizeChange={refollow}
          // A text area reports no move of its cursor by a key, so while one has focus each frame
          // drawn checks that its cursor is in view.
          {...given({ renderBefore: focusedArea ? refollow : undefined })}
        >
          {fields.map((field, index) => {
            const isFocused = focused && index === current;
            const message = edited.has(field.key) ? undefined : messageOf(messages, field.key);
            return (
              // The focused field is raised over the ones after it, so an open select's list covers them.
              <box
                key={field.key}
                flexDirection="column"
                flexShrink={0}
                zIndex={isFocused ? 1 : 0}
                // A message that moves from one field to another can leave the total height as it was.
                onSizeChange={refollow}
              >
                {field.kind === "checkbox" ? null : (
                  <Line fg={isFocused ? colours.focus : colours.mutedText}>{field.label}</Line>
                )}
                {fieldOf(field, isFocused, () => focusStop(index))}
                {message === undefined ? null : <Text fg={colours.error}>{message}</Text>}
              </box>
            );
          })}
          {buttons.length === 0 ? null : (
            <box
              flexDirection="row"
              height={1}
              flexShrink={0}
              gap={1}
              {...(props.dialogButtons === true
                ? { justifyContent: "flex-end", marginTop: 1 }
                : {})}
            >
              {buttons}
            </box>
          )}
        </box>
      </box>
      {scroll.below ? (
        <box height={1} flexShrink={0}>
          <Line grow fg={colours.mutedText}>
            {MORE_BELOW}
          </Line>
        </box>
      ) : null}
    </box>
  );
}
