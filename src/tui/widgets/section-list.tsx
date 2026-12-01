import { useLayoutEffect, useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours, useIcons } from "../theme.tsx";
import { ROWS_LAYER, type RowsControl, registerRows } from "./commands.ts";
import type { FocusProps } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { MARK_WIDTH, nextIndex } from "./rows.tsx";
import { Line } from "./text.tsx";

export interface SectionItem {
  readonly key: string;
  readonly label: string;
  /** Muted, at the end of the row, as a count. */
  readonly detail?: string;
}

export interface SectionGroup {
  readonly title: string;
  readonly items: readonly SectionItem[];
}

export interface SectionListProps extends FocusProps {
  readonly groups: readonly SectionGroup[];
  /** The key of the item under the cursor. */
  readonly cursor: string;
  readonly onCursorChange: (key: string) => void;
}

/**
 * Items under group headings, which the cursor passes over: a sidebar's sections. It takes the row
 * keys, and draws every row, so it is for a list that fits its column.
 */
export function SectionList(props: SectionListProps) {
  const { groups, cursor, focused = false, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const items = groups.flatMap((group) => group.items);
  const latest = useRef({ props, items });
  useLayoutEffect(() => {
    latest.current = { props, items };
  });

  const control = useMemo<RowsControl>(
    () => ({
      hasRows: () => latest.current.items.length > 0,
      move(to) {
        const { props: now, items: all } = latest.current;
        const from = Math.max(
          0,
          all.findIndex((item) => item.key === now.cursor),
        );
        const next = all[nextIndex(from, to, all.length, all.length)];
        if (next === undefined || next.key === now.cursor) return false;
        now.onCursorChange(next.key);
        return true;
      },
      open: () => false,
      close: () => false,
    }),
    [],
  );
  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : registerRows(box, control);
  }, [control]);
  useCommandLayer(ROWS_LAYER, { target, ...given({ active }) });

  const rows = groups.map((group, index) => (
    <box key={group.title} flexDirection="column" flexShrink={0} marginTop={index > 0 ? 1 : 0}>
      <box flexDirection="row" height={1} paddingLeft={1}>
        <Line grow bold fg={colours.mutedText}>
          {group.title}
        </Line>
      </box>
      {group.items.map((item) => {
        const selected = item.key === cursor;
        return (
          <box
            key={item.key}
            flexDirection="row"
            height={1}
            flexShrink={0}
            paddingRight={1}
            {...given({
              backgroundColor: selected
                ? focused
                  ? colours.selection
                  : colours.surface
                : undefined,
            })}
            onMouseDown={() => {
              latest.current.props.onCursorChange(item.key);
              latest.current.props.onFocusRequest?.();
            }}
          >
            <Line width={MARK_WIDTH + 1} fg={focused ? colours.focus : colours.mutedText}>
              {selected ? ` ${icons.cursor}` : ""}
            </Line>
            <Line grow bold={selected} fg={selected && focused ? colours.focus : colours.text}>
              {item.label}
            </Line>
            {item.detail === undefined ? null : (
              <Line width={lineWidth(item.detail) + 1} shrink fg={colours.mutedText}>
                {` ${item.detail}`}
              </Line>
            )}
          </box>
        );
      })}
    </box>
  ));

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      overflow="hidden"
      onMouseDown={() => latest.current.props.onFocusRequest?.()}
    >
      {rows}
    </kit-box>
  );
}
