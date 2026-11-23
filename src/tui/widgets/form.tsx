import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { Button } from "./button.tsx";
import { Checkbox } from "./checkbox.tsx";
import { FORM_LAYER, FORMS, type Step } from "./commands.ts";
import { useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import { Select, type SelectOption } from "./select.tsx";
import { Line } from "./text.tsx";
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
  | (FieldBase & { readonly kind: "checkbox" })
  | (FieldBase & {
      readonly kind: "select";
      readonly options: readonly SelectOption[];
      readonly placeholder?: string;
    });

export interface FormProps {
  readonly fields: readonly FormField[];
  /** The caller's; the form reports each change through `onChange`. */
  readonly values: FormValues;
  readonly onChange: (key: string, value: FormValue) => void;
  /**
   * A message under each field that has one. A field's message goes once the field changes, until
   * the next submit; messages that say something new move focus to the first field that has one.
   */
  readonly messages?: Readonly<Record<string, string>>;
  /** `mod+s` in any field, `enter` in a one-line field, or the submit button. */
  readonly onSubmit: (values: FormValues, changed: boolean) => void;
  /** `escape`, or the cancel button. */
  readonly onCancel: (changed: boolean) => void;
  /** A button after the fields, when given; so is `cancelLabel`. */
  readonly submitLabel?: string;
  readonly cancelLabel?: string;
  /** Whether the form holds focus at all; it gives it to one of its fields. */
  readonly focused?: boolean;
  /** A click on a field focuses it within the form, and asks the caller for focus. */
  readonly onFocusRequest?: () => void;
  readonly active?: ReactiveMatcher;
}

/** Whether any value differs from the one the form was opened with. */
export function formChanged(opened: FormValues, values: FormValues): boolean {
  const keys = new Set([...Object.keys(opened), ...Object.keys(values)]);
  for (const key of keys) if (opened[key] !== values[key]) return true;
  return false;
}

type Stop = { readonly field: FormField } | { readonly button: "submit" | "cancel" };

function stopsOf(props: FormProps): Stop[] {
  const stops: Stop[] = props.fields.map((field) => ({ field }));
  if (props.submitLabel !== undefined) stops.push({ button: "submit" });
  if (props.cancelLabel !== undefined) stops.push({ button: "cancel" });
  return stops;
}

const NO_MESSAGES: Readonly<Record<string, string>> = {};

/**
 * Fields in order with one focused, which `tab` and `shift+tab` move, wrapping at the ends; `tab`
 * also leaves a text area. The renderer moves no focus on a click, so a click on a field focuses it
 * through the form's state.
 */
export function Form(props: FormProps) {
  const { fields, values, messages = NO_MESSAGES, focused = true, active } = props;
  const colours = useColours();
  const target = useRef<BoxRenderable | null>(null);
  const [opened] = useState(values);
  const stops = stopsOf(props);
  const [at, setAt] = useState(0);
  const current = Math.min(at, stops.length - 1);
  // The fields changed since the last submit, whose messages are hidden.
  const [edited, setEdited] = useState<ReadonlySet<string>>(new Set());

  const latest = useLatest({ props, stops, opened });
  const control = useMemo(
    () => ({
      move(step: Step) {
        const count = latest.current.stops.length;
        if (count > 0) setAt((from) => (Math.min(from, count - 1) + step + count) % count);
      },
      submit() {
        const { props: now, opened: first } = latest.current;
        setEdited(new Set());
        now.onSubmit(now.values, formChanged(first, now.values));
      },
      cancel() {
        const { props: now, opened: first } = latest.current;
        now.onCancel(formChanged(first, now.values));
      },
    }),
    [latest],
  );
  useControl(FORMS, target, control);
  useCommandLayer(FORM_LAYER, { target, within: true, ...given({ active }) });

  // Keyed by what the messages say, so a caller that builds the object on every render moves no focus.
  const said = fields.map((field) => messages[field.key] ?? "").join("\n");
  useLayoutEffect(() => {
    const { fields: all, messages: now = NO_MESSAGES } = latest.current.props;
    const first = all.findIndex((field) => now[field.key] !== undefined);
    if (said !== "" && first >= 0) setAt(first);
  }, [said, latest]);

  const focusStop = (index: number) => {
    setAt(index);
    latest.current.props.onFocusRequest?.();
  };

  const change = (key: string, value: FormValue) => {
    setEdited((was) => (was.has(key) ? was : new Set([...was, key])));
    latest.current.props.onChange(key, value);
  };

  const fieldOf = (field: FormField, isFocused: boolean, focusHere: () => void): ReactNode => {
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
          />
        );
      case "checkbox":
        return (
          <Checkbox
            {...common}
            label={field.label}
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

  return (
    <box ref={target} flexDirection="column" flexShrink={0}>
      {fields.map((field, index) => {
        const isFocused = focused && index === current;
        const message = edited.has(field.key) ? undefined : messages[field.key];
        return (
          // The focused field is raised over the ones after it, so an open select's list covers them.
          <box key={field.key} flexDirection="column" flexShrink={0} zIndex={isFocused ? 1 : 0}>
            {field.kind === "checkbox" ? null : (
              <Line fg={isFocused ? colours.focus : colours.mutedText}>{field.label}</Line>
            )}
            {fieldOf(field, isFocused, () => focusStop(index))}
            {message === undefined ? null : <Line fg={colours.error}>{message}</Line>}
          </box>
        );
      })}
      {buttons.length === 0 ? null : (
        <box flexDirection="row" height={1} flexShrink={0} gap={1}>
          {buttons}
        </box>
      )}
    </box>
  );
}
