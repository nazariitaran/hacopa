import { type Ref, useImperativeHandle, useMemo } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useTextField } from "../editing/field.tsx";
import { useColours } from "../theme.tsx";
import { TEXT_EDITOR_LAYER, TEXT_EDITORS } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import "./renderables.ts";
import { editorColours } from "./text-field.tsx";

export interface TextEditorProps extends FocusProps {
  /** The text it opens with; it holds its own text from then on, and a new `key` opens it afresh. */
  readonly text: string;
  /** Drawn in the border, shortened to fit. */
  readonly title: string;
  /** `mod+s`, given the text as it stands. */
  readonly onSave: (text: string) => void;
  /** `escape`, given the text as it stands. */
  readonly onClose: (text: string) => void;
  /** Reads the text as it stands, for a caller that needs it between a save and a close. */
  readonly handle?: Ref<TextEditorHandle>;
}

export interface TextEditorHandle {
  text(): string | undefined;
}

/**
 * A text area that fills its place, on the editing keys, with save and close keys of its own
 * (`field:text-editor`). Its text is read only when it is saved or closed, so a keystroke costs the
 * same on a long text as on a short one.
 */
export function TextEditor(props: TextEditorProps) {
  const { text, title, focused = false, active } = props;
  const colours = useColours();
  const field = useTextField("textarea", active);
  const latest = useLatest(props);
  const control = useMemo(
    () => ({
      save() {
        const area = field.ref.current;
        if (area !== null) latest.current.onSave(area.plainText);
      },
      close() {
        const area = field.ref.current;
        if (area !== null) latest.current.onClose(area.plainText);
      },
    }),
    [field.ref, latest],
  );
  useControl(TEXT_EDITORS, field.ref, control);
  useImperativeHandle(props.handle, () => ({ text: () => field.ref.current?.plainText }), [
    field.ref,
  ]);
  useCommandLayer(TEXT_EDITOR_LAYER, {
    target: field.ref,
    ...(active === undefined ? {} : { active }),
  });
  return (
    <kit-box
      border
      fittedTitle={title}
      borderColor={focused ? colours.focus : colours.border}
      focusedBorderColor={colours.focus}
      titleColor={focused ? colours.focus : colours.accent}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      paddingLeft={1}
      paddingRight={1}
      onMouseDown={() => latest.current.onFocusRequest?.()}
    >
      <textarea
        ref={field.ref}
        keyBindings={field.keyBindings}
        focused={focused}
        initialValue={text}
        {...editorColours(colours)}
        flexGrow={1}
        flexBasis={0}
      />
    </kit-box>
  );
}
