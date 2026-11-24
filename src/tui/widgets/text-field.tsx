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
}

export function fieldColours(colours: ThemeColours) {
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
 * One line of editable text on the editing keys, its value the caller's. The renderer does not move
 * focus on a click, so a click asks the caller for it.
 */
export function TextField(props: TextFieldProps) {
  const { value, placeholder = "", focused = false, active } = props;
  const colours = useColours();
  const field = useTextField("input", active);
  const latest = useLatest(props);
  return (
    <input
      ref={field.ref}
      keyBindings={field.keyBindings}
      focused={focused}
      value={value}
      placeholder={placeholder}
      {...fieldColours(colours)}
      flexShrink={0}
      onInput={(text: string) => latest.current.onChange(text)}
      onSubmit={() => latest.current.onSubmit?.()}
      onMouseDown={() => latest.current.onFocusRequest?.()}
    />
  );
}

/** Several lines of editable text on the editing keys, its value the caller's. */
export function TextArea(props: TextAreaProps) {
  const { value, placeholder = "", focused = false, height = 3, active } = props;
  const colours = useColours();
  const field = useTextField("textarea", active);
  const latest = useLatest(props);
  useLayoutEffect(() => {
    const area = field.ref.current;
    if (area !== null && area.plainText !== value) area.setText(value);
  }, [field.ref, value]);
  return (
    <textarea
      ref={field.ref}
      keyBindings={field.keyBindings}
      focused={focused}
      initialValue={value}
      placeholder={placeholder}
      {...fieldColours(colours)}
      height={height}
      flexShrink={0}
      // The text area also reports the text it was given, which is no change of the caller's value.
      onContentChange={() => {
        const text = field.ref.current?.plainText;
        if (text !== undefined && text !== latest.current.value) latest.current.onChange(text);
      }}
      onMouseDown={() => latest.current.onFocusRequest?.()}
    />
  );
}
