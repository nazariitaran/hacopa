import { useLayoutEffect } from "react";
import type { ThemeColours } from "../../core/themes/tokens.ts";
import { useTextField } from "../editing/field.tsx";
import { useColours } from "../theme.tsx";
import { type FocusProps, useLatest } from "./controls.ts";

interface FieldProps extends FocusProps {
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Shown in the muted text colour while the field is empty. */
  readonly placeholder?: string;
}

export interface TextFieldProps extends FieldProps {
  /** `enter` in the field. */
  readonly onSubmit?: () => void;
}

export interface TextAreaProps extends FieldProps {
  /** Rows; the text scrolls inside them. */
  readonly height?: number;
  /** Takes the rows its column has left, in place of `height`. */
  readonly grow?: boolean;
}

/** Colours for a text field or text area: `selection` background when focused, `surface` unfocused. */
export function fieldColours(colours: ThemeColours) {
  return {
    textColor: colours.text,
    focusedTextColor: colours.text,
    backgroundColor: colours.surface,
    focusedBackgroundColor: colours.selection,
    placeholderColor: colours.mutedText,
    cursorColor: colours.focus,
    selectionBg: colours.caret,
    selectionFg: colours.background,
  };
}

/** Colours for a full-pane text editor whose outer border already signals focus. */
export function editorColours(colours: ThemeColours) {
  return {
    textColor: colours.text,
    focusedTextColor: colours.text,
    backgroundColor: colours.surface,
    focusedBackgroundColor: colours.surface,
    placeholderColor: colours.mutedText,
    cursorColor: colours.focus,
    selectionBg: colours.selection,
    selectionFg: colours.text,
  };
}

/**
 * One line of editable text on the editing keys, its value the caller's. Draws a left edge in
 * `fieldBorder` (or heavy `focus` with `selection` background while focused) so the field stays
 * visible even when empty. The renderer does not move focus on a click, so a click asks the caller
 * for it.
 */
export function TextField(props: TextFieldProps) {
  const { value, placeholder = "", focused = false, active } = props;
  const colours = useColours();
  const field = useTextField("input", active);
  const latest = useLatest(props);
  return (
    <box
      flexDirection="row"
      border={["left"]}
      borderStyle={focused ? "heavy" : "single"}
      borderColor={focused ? colours.focus : colours.fieldBorder}
      backgroundColor={focused ? colours.selection : colours.surface}
      height={1}
      flexShrink={0}
      onMouseDown={() => latest.current.onFocusRequest?.()}
    >
      <input
        ref={field.ref}
        keyBindings={field.keyBindings}
        focused={focused}
        value={value}
        placeholder={placeholder}
        {...fieldColours(colours)}
        flexGrow={1}
        flexShrink={1}
        // OpenTUI keeps a fifth of the width free past the cursor, which scrolls a text that fits.
        scrollMargin={0}
        onInput={(text: string) => latest.current.onChange(text)}
        onSubmit={() => latest.current.onSubmit?.()}
      />
    </box>
  );
}

/** Several lines of editable text on the editing keys, its value the caller's. */
export function TextArea(props: TextAreaProps) {
  const { value, placeholder = "", focused = false, height = 3, active } = props;
  const rows = props.grow === true ? undefined : height;
  const colours = useColours();
  const field = useTextField("textarea", active);
  const latest = useLatest(props);
  useLayoutEffect(() => {
    const area = field.ref.current;
    if (area !== null && area.plainText !== value) area.setText(value);
  }, [field.ref, value]);
  return (
    <box
      flexDirection="row"
      border={["left"]}
      borderStyle={focused ? "heavy" : "single"}
      borderColor={focused ? colours.focus : colours.fieldBorder}
      backgroundColor={focused ? colours.selection : colours.surface}
      {...(rows === undefined
        ? { flexGrow: 1, flexShrink: 1, flexBasis: 0, minHeight: 1 }
        : { height: rows, flexShrink: 0 })}
      onMouseDown={() => latest.current.onFocusRequest?.()}
    >
      <textarea
        ref={field.ref}
        keyBindings={field.keyBindings}
        focused={focused}
        initialValue={value}
        placeholder={placeholder}
        {...fieldColours(colours)}
        {...(rows === undefined ? {} : { height: rows })}
        flexGrow={1}
        flexShrink={1}
        // The text area also reports the text it was given, which is no change of the caller's value.
        onContentChange={() => {
          const text = field.ref.current?.plainText;
          if (text !== undefined && text !== latest.current.value) latest.current.onChange(text);
        }}
      />
    </box>
  );
}
