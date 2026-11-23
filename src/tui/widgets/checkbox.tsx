import { useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { CHECKBOX_LAYER, CHECKBOXES } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { Line } from "./text.tsx";

export interface CheckboxProps extends FocusProps {
  readonly label: string;
  readonly checked: boolean;
  readonly onChange: (checked: boolean) => void;
}

/** A mark and a label on one line; `space`, `enter` and a click toggle it. */
export function Checkbox(props: CheckboxProps) {
  const { label, checked, focused = false, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo(
    () => ({ toggle: () => latest.current.onChange(!latest.current.checked) }),
    [latest],
  );
  useControl(CHECKBOXES, target, control);
  useCommandLayer(CHECKBOX_LAYER, { target, ...given({ active }) });
  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      flexDirection="row"
      height={1}
      flexShrink={0}
      {...given({ backgroundColor: focused ? colours.selection : undefined })}
      onMouseDown={() => {
        latest.current.onFocusRequest?.();
        control.toggle();
      }}
    >
      <Line width={2} fg={focused ? colours.text : colours.accent}>
        {checked ? icons.checkboxOn : icons.checkboxOff}
      </Line>
      <Line width={lineWidth(label)} shrink>
        {label}
      </Line>
    </kit-box>
  );
}
