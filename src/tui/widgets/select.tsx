import type { ReactiveMatcher } from "@opentui/keymap";
import { useLayoutEffect, useMemo, useRef, useState } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { SELECT_LAYER, SELECT_LIST_LAYER, SELECT_LISTS, SELECTS } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { RowsView } from "./rows.tsx";
import { Line } from "./text.tsx";

export interface SelectOption {
  readonly value: string;
  readonly label: string;
}

export interface SelectProps extends FocusProps {
  readonly options: readonly SelectOption[];
  /** The value chosen; one no option has shows as nothing chosen. */
  readonly value: string;
  readonly onChange: (value: string) => void;
  /** Shown while no option is chosen. */
  readonly placeholder?: string;
}

/** The most rows the open list shows; it scrolls past them. */
export const SELECT_ROWS = 6;

function OpenList(props: {
  options: readonly SelectOption[];
  start: number;
  focused: boolean;
  active: ReactiveMatcher | undefined;
  onChoose: (value: string) => void;
  onClose: () => void;
}) {
  const { options, focused, active } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const [kept, setCursor] = useState(props.start);
  // The options can shrink while the list is open.
  const cursor = Math.min(kept, options.length - 1);
  const latest = useLatest({ ...props, cursor });
  const control = useMemo(
    () => ({
      choose() {
        const { options: all, cursor: at, onChoose } = latest.current;
        const option = all[at];
        if (option !== undefined) onChoose(option.value);
      },
      close: () => latest.current.onClose(),
    }),
    [latest],
  );
  useControl(SELECT_LISTS, target, control);
  useCommandLayer(SELECT_LIST_LAYER, { target, ...given({ active }) });
  return (
    // A zIndex orders a box among its siblings only: one that holds the select raises itself too.
    <box
      position="absolute"
      top={1}
      left={0}
      width="100%"
      height={Math.min(options.length, SELECT_ROWS)}
      zIndex={1}
      backgroundColor={colours.surface}
    >
      <RowsView
        target={target}
        focused={focused}
        {...given({ active })}
        count={options.length}
        cursor={cursor}
        onCursor={setCursor}
        onRowClick={(index) => {
          const option = options[index];
          if (option !== undefined) latest.current.onChoose(option.value);
        }}
        rowKey={(index) => options[index]?.value ?? index}
        renderRow={(index) => <Line grow>{options[index]?.label ?? ""}</Line>}
      />
    </box>
  );
}

/**
 * The chosen option on one line. `enter`, `space` or a click opens the list over what is below it;
 * `enter` or a click chooses, `escape` closes it unchanged, and so does losing focus.
 */
export function Select(props: SelectProps) {
  const { options, value, placeholder = "", focused = false, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const [open, setOpen] = useState(false);
  const isOpen = open && focused && options.length > 0;
  // A list that is not shown is closed, so it does not open again by itself when it could.
  useLayoutEffect(() => {
    if (open && !isOpen) setOpen(false);
  }, [open, isOpen]);

  const latest = useLatest(props);
  const control = useMemo(
    () => ({
      open() {
        if (latest.current.options.length === 0) return false;
        setOpen(true);
        return true;
      },
    }),
    [latest],
  );
  useControl(SELECTS, target, control);
  useCommandLayer(SELECT_LAYER, { target, ...given({ active }) });

  const index = options.findIndex((option) => option.value === value);
  const chosen = options[index];
  return (
    <box position="relative" height={1} flexShrink={0} zIndex={isOpen ? 1 : 0}>
      <kit-box
        ref={target}
        focusable
        focused={focused && !isOpen}
        flexDirection="row"
        height={1}
        backgroundColor={focused ? colours.selection : colours.surface}
        onMouseDown={() => {
          latest.current.onFocusRequest?.();
          setOpen((was) => !was && latest.current.options.length > 0);
        }}
      >
        <Line grow fg={chosen === undefined ? colours.mutedText : colours.text}>
          {chosen?.label ?? placeholder}
        </Line>
        <Line width={2} align="right" fg={focused ? colours.text : colours.accent}>
          {icons.expanded}
        </Line>
      </kit-box>
      {isOpen ? (
        <OpenList
          options={options}
          start={Math.max(0, index)}
          focused={focused}
          active={active}
          onChoose={(next) => {
            setOpen(false);
            if (next !== latest.current.value) latest.current.onChange(next);
          }}
          onClose={() => setOpen(false)}
        />
      ) : null}
    </box>
  );
}
