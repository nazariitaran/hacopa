import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, type RefObject, useMemo, useRef, useState } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { Button } from "./button.tsx";
import { DIALOG_LAYER, DIALOGS, type Step } from "./commands.ts";
import { useControl, useLatest } from "./controls.ts";
import { Form, type FormField, type FormValues } from "./form.tsx";
import { given } from "./given.ts";
import { List } from "./list.tsx";
import type { KitBoxRenderable } from "./renderables.ts";
import { Text } from "./text.tsx";

export interface DialogButton {
  /** What the dialog answers when the button is pressed. */
  readonly key: string;
  readonly label: string;
}

/** What a dialog's content is given: whether it has focus, and how to ask for it. */
export interface DialogContentFocus {
  readonly focused: boolean;
  readonly onFocusRequest: () => void;
  readonly active?: ReactiveMatcher;
}

export interface DialogProps {
  readonly title: string;
  /** Plain text; it wraps. */
  readonly body?: string;
  /** Between the body and the buttons; it takes focus before them. */
  readonly content?: (focus: DialogContentFocus) => ReactNode;
  /** In a row, in order; any number. */
  readonly buttons: readonly DialogButton[];
  /** The button focused first, when there is no content; the first unless given. */
  readonly initialButton?: string;
  readonly onButton: (key: string) => void;
  /** `escape`. */
  readonly onCancel: () => void;
  /** `enter` while the content has focus. */
  readonly onAccept?: () => void;
  readonly focused?: boolean;
  /** A click on a button or the content focuses it within the dialog, and asks for focus. */
  readonly onFocusRequest?: () => void;
  readonly active?: ReactiveMatcher;
  /** Cells, borders included; the dialog never grows past its area. */
  readonly width?: number;
}

export const DIALOG_WIDTH = 50;

/**
 * A box with a title, a body and buttons, centred over what is below. `tab`, `shift+tab` and the
 * arrows move between the content and the buttons, `tab` wrapping at the ends and the arrows not;
 * `enter` runs the focused button, `escape` cancels, and a click on a button runs it.
 */
export function Dialog(props: DialogProps) {
  const { title, body, content, buttons, focused = true, active, width = DIALOG_WIDTH } = props;
  if (buttons.length === 0)
    throw new Error("a dialog needs a button, or it could never take focus");
  const target = useRef<KitBoxRenderable | null>(null);
  const stops = (content === undefined ? 0 : 1) + buttons.length;
  const [at, setAt] = useState(() => {
    if (content !== undefined) return 0;
    return Math.max(
      0,
      buttons.findIndex((button) => button.key === props.initialButton),
    );
  });
  const current = Math.min(at, stops - 1);

  const latest = useLatest({ props, stops, current });
  const control = useMemo(
    () => ({
      move(step: Step, wrap = true) {
        const count = latest.current.stops;
        if (count === 0) return;
        setAt((from) => {
          const to = Math.min(from, count - 1) + step;
          return wrap ? (to + count) % count : Math.max(0, Math.min(count - 1, to));
        });
      },
      accept() {
        const { props: now, current: at } = latest.current;
        const { onAccept } = now;
        // Only the content takes `enter` here: a button's own key presses it, whatever it is bound to.
        if (onAccept === undefined || now.content === undefined || at !== 0) return false;
        onAccept();
        return true;
      },
      cancel: () => latest.current.props.onCancel(),
    }),
    [latest],
  );
  useControl(DIALOGS, target, control);
  useCommandLayer(DIALOG_LAYER, { target, within: true, ...given({ active }) });

  const focusStop = (index: number) => {
    setAt(index);
    latest.current.props.onFocusRequest?.();
  };
  const first = content === undefined ? 0 : 1;
  return (
    <DialogFrame title={title} focused={focused} width={width} frame={target}>
      {body === undefined ? null : <Text>{body}</Text>}
      {content?.({
        focused: focused && current === 0,
        onFocusRequest: () => focusStop(0),
        ...given({ active }),
      })}
      <box flexDirection="row" height={1} flexShrink={0} gap={1} justifyContent="flex-end">
        {buttons.map((button, index) => (
          <Button
            key={button.key}
            label={button.label}
            focused={focused && current === first + index}
            onFocusRequest={() => focusStop(first + index)}
            onPress={() => latest.current.props.onButton(button.key)}
            {...given({ active })}
          />
        ))}
      </box>
    </DialogFrame>
  );
}

/** A dialog's box: centred in its area, on `surface`, its border `focus` while it has focus. */
function DialogFrame(props: {
  title: string;
  focused: boolean;
  width: number;
  frame?: RefObject<KitBoxRenderable | null>;
  children: ReactNode;
}) {
  const colours = useColours();
  const { focused } = props;
  return (
    <box width="100%" height="100%" alignItems="center" justifyContent="center">
      <kit-box
        {...given({ ref: props.frame })}
        border
        fittedTitle={props.title}
        borderColor={focused ? colours.focus : colours.border}
        titleColor={focused ? colours.focus : colours.accent}
        backgroundColor={colours.surface}
        width={props.width}
        maxWidth="100%"
        maxHeight="100%"
        flexDirection="column"
        paddingLeft={1}
        paddingRight={1}
        gap={1}
      >
        {props.children}
      </kit-box>
    </box>
  );
}

export interface ConfirmDialogProps {
  readonly title: string;
  readonly body?: string;
  /** "OK" unless given. */
  readonly confirmLabel?: string;
  /** "Cancel" unless given. */
  readonly cancelLabel?: string;
  /** True for the confirm button; false for the cancel button and `escape`. */
  readonly onAnswer: (confirmed: boolean) => void;
  readonly focused?: boolean;
  readonly active?: ReactiveMatcher;
}

/**
 * A question with a confirm and a cancel button, the cancel button focused: every confirm in the app
 * guards a delete, a discard or a quit, so a stray `enter` keeps things as they are.
 */
export function ConfirmDialog(props: ConfirmDialogProps) {
  const { confirmLabel = "OK", cancelLabel = "Cancel", onAnswer } = props;
  return (
    <Dialog
      title={props.title}
      {...given({ body: props.body, focused: props.focused, active: props.active })}
      buttons={[
        { key: "confirm", label: confirmLabel },
        { key: "cancel", label: cancelLabel },
      ]}
      initialButton="cancel"
      onButton={(key) => onAnswer(key === "confirm")}
      onCancel={() => onAnswer(false)}
    />
  );
}

export interface ChoiceDialogProps {
  readonly title: string;
  readonly body?: string;
  readonly options: readonly { readonly value: string; readonly label: string }[];
  /** The option under the cursor when the dialog opens. */
  readonly initial: string;
  readonly confirmLabel?: string;
  readonly cancelLabel?: string;
  /** The chosen option's value; undefined for the cancel button and `escape`. */
  readonly onAnswer: (value: string | undefined) => void;
  readonly focused?: boolean;
  readonly active?: ReactiveMatcher;
}

/** The most options the choice list shows; it scrolls past them. */
export const CHOICE_ROWS = 8;

/**
 * Options in a list, the given one under the cursor, then a confirm and a cancel button. `enter` in
 * the list or the confirm button answers with the option under the cursor.
 */
export function ChoiceDialog(props: ChoiceDialogProps) {
  const { options, confirmLabel = "OK", cancelLabel = "Cancel", onAnswer } = props;
  const [cursor, setCursor] = useState(props.initial);
  const latest = useLatest(cursor);
  const choose = () => {
    const chosen = options.find((option) => option.value === latest.current) ?? options[0];
    onAnswer(chosen?.value);
  };
  return (
    <Dialog
      title={props.title}
      {...given({ body: props.body, focused: props.focused, active: props.active })}
      content={(focus) => (
        <box height={Math.min(options.length, CHOICE_ROWS) || 1} flexShrink={0}>
          <List
            {...focus}
            items={options}
            itemKey={(option) => option.value}
            label={(option) => option.label}
            cursor={cursor}
            onCursorChange={(key) => setCursor(String(key))}
          />
        </box>
      )}
      buttons={[
        { key: "confirm", label: confirmLabel },
        { key: "cancel", label: cancelLabel },
      ]}
      onButton={(key) => (key === "confirm" ? choose() : onAnswer(undefined))}
      onCancel={() => onAnswer(undefined)}
      onAccept={choose}
    />
  );
}

export interface FormDialogProps {
  readonly title: string;
  readonly body?: string;
  readonly fields: readonly FormField[];
  /** The values the form opens with; the dialog keeps the edited ones. */
  readonly values: FormValues;
  /** A message under each field that has one, as `Form` shows them. */
  readonly messages?: Readonly<Record<string, string>>;
  /** "OK" unless given. */
  readonly submitLabel?: string;
  /** "Cancel" unless given. */
  readonly cancelLabel?: string;
  /** `enter` in a one-line field, `mod+s`, or the submit button. */
  readonly onSubmit: (values: FormValues) => void;
  /** `escape`, or the cancel button. */
  readonly onCancel: () => void;
  /** The values after each edit. */
  readonly onChange?: (values: FormValues) => void;
  readonly focused?: boolean;
  readonly active?: ReactiveMatcher;
  readonly width?: number;
}

/**
 * A form in a dialog's box, its submit and cancel buttons after the fields. Its keys are the form's:
 * `tab`, `shift+tab` and the arrows walk the fields and the buttons, `escape` cancels.
 */
export function FormDialog(props: FormDialogProps) {
  const {
    submitLabel = "OK",
    cancelLabel = "Cancel",
    focused = true,
    width = DIALOG_WIDTH,
  } = props;
  const [values, setValues] = useState(props.values);
  // Two keys between frames must each build on the one before.
  const valuesNow = useRef(values);
  return (
    <DialogFrame title={props.title} focused={focused} width={width}>
      {props.body === undefined ? null : <Text>{props.body}</Text>}
      <Form
        fields={props.fields}
        values={values}
        onChange={(key, value) => {
          const next = { ...valuesNow.current, [key]: value };
          valuesNow.current = next;
          setValues(next);
          props.onChange?.(next);
        }}
        onSubmit={(submitted) => props.onSubmit(submitted)}
        onCancel={() => props.onCancel()}
        submitLabel={submitLabel}
        cancelLabel={cancelLabel}
        dialogButtons
        focused={focused}
        {...given({ messages: props.messages, active: props.active })}
      />
    </DialogFrame>
  );
}
