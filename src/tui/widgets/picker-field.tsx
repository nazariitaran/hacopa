import { useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { PICKER_FIELD_LAYER, PICKER_FIELDS } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { Line } from "./text.tsx";

export interface PickerFieldProps extends FocusProps {
  /** What is picked, on one line, cut to fit. */
  readonly text: string;
  /** `enter`, `space` or a click: the caller opens what picks the value. */
  readonly onOpen: () => void;
}

/** A value picked elsewhere, on one line; `enter`, `space` and a click ask the caller to pick it. */
export function PickerField(props: PickerFieldProps) {
  const { text, focused = false, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo(() => ({ open: () => latest.current.onOpen() }), [latest]);
  useControl(PICKER_FIELDS, target, control);
  useCommandLayer(PICKER_FIELD_LAYER, { target, ...given({ active }) });
  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      flexDirection="row"
      height={1}
      flexShrink={0}
      backgroundColor={focused ? colours.selection : colours.surface}
      onMouseDown={() => {
        latest.current.onFocusRequest?.();
        control.open();
      }}
    >
      <Line grow>{text}</Line>
      <Line width={2} align="right" fg={focused ? colours.text : colours.accent}>
        {icons.collapsed}
      </Line>
    </kit-box>
  );
}
