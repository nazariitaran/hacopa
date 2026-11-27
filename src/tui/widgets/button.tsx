import { useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { BUTTON_LAYER, BUTTONS } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { Line } from "./text.tsx";

export interface ButtonProps extends FocusProps {
  readonly label: string;
  readonly onPress: () => void;
}

/** A label between brackets; `enter`, `space` and a click press it. */
export function Button(props: ButtonProps) {
  const { label, focused = false, active } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const latest = useLatest(props);
  const control = useMemo(
    () => ({ press: () => latest.current.onPress(), label: () => latest.current.label }),
    [latest],
  );
  useControl(BUTTONS, target, control);
  useCommandLayer(BUTTON_LAYER, { target, ...given({ active }) });
  const text = `[ ${label} ]`;
  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      flexDirection="row"
      height={1}
      flexShrink={1}
      minWidth={0}
      backgroundColor={focused ? colours.selection : colours.surface}
      onMouseDown={() => {
        latest.current.onFocusRequest?.();
        control.press();
      }}
    >
      <Line width={lineWidth(text)} shrink bold={focused}>
        {text}
      </Line>
    </kit-box>
  );
}
