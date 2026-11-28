import { useLayoutEffect, useMemo, useRef } from "react";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { CHIPS_LAYER, ROWS_LAYER, type RowsControl, registerRows } from "./commands.ts";
import { type FocusProps, useLatest } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import { given } from "./given.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { nextIndex, type RowKey } from "./rows.tsx";
import { Line } from "./text.tsx";

/** The most rows a group of chips takes; the rows with the cursor show past that. */
const CHIP_ROWS = 2;

export interface Chip {
  readonly key: RowKey;
  /** The mark before the text, in its own colour. */
  readonly mark: string;
  readonly markColour: string;
  readonly text: string;
}

export interface ChipsProps extends FocusProps {
  readonly label: string;
  readonly labelWidth: number;
  /** The cells the label and the chips have together. */
  readonly width: number;
  readonly chips: readonly Chip[];
  readonly cursor: RowKey | undefined;
  readonly onCursorChange: (key: RowKey) => void;
}

const chipWidth = (chip: Chip) => lineWidth(` ${chip.mark} ${chip.text} `);

/** Which chips each row holds, filled left to right. */
function rowsOfChips(chips: readonly Chip[], room: number): Chip[][] {
  const rows: Chip[][] = [];
  let used = 0;
  for (const chip of chips) {
    const cells = chipWidth(chip);
    const row = rows.at(-1);
    if (row === undefined || used + cells > room) {
      rows.push([chip]);
      used = cells;
    } else {
      row.push(chip);
      used += cells;
    }
  }
  return rows;
}

/**
 * Short items side by side after a label, wrapping onto a second row. The row keys and `left` and
 * `right` move the cursor, which shows only while the chips have focus.
 */
export function Chips(props: ChipsProps) {
  const { label, labelWidth, chips, cursor, focused = false, active } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const latest = useLatest(props);

  const control = useMemo<RowsControl>(
    () => ({
      hasRows: () => latest.current.chips.length > 0,
      move(to) {
        const { chips: all, cursor: key, onCursorChange } = latest.current;
        const from = Math.max(
          0,
          all.findIndex((chip) => chip.key === key),
        );
        const next = all[nextIndex(from, to, all.length, all.length)];
        if (next !== undefined && next.key !== key) onCursorChange(next.key);
      },
      open() {},
      close() {},
    }),
    [latest],
  );
  useLayoutEffect(() => {
    const box = target.current;
    return box === null ? undefined : registerRows(box, control);
  }, [control]);
  useCommandLayer(ROWS_LAYER, { target, ...given({ active }) });
  useCommandLayer(CHIPS_LAYER, { target, ...given({ active }) });

  const rows = rowsOfChips(chips, Math.max(1, props.width - labelWidth));
  const at = Math.max(
    0,
    rows.findIndex((row) => row.some((chip) => chip.key === cursor)),
  );
  const first = focused ? Math.max(0, Math.min(at - CHIP_ROWS + 1, rows.length - CHIP_ROWS)) : 0;
  const shown = rows.slice(first, first + CHIP_ROWS);
  const hidden = chips.length - shown.reduce((count, row) => count + row.length, 0);

  return (
    <kit-box ref={target} focusable focused={focused} flexDirection="column" flexShrink={0}>
      {shown.map((row, index) => (
        <box key={row[0]?.key ?? index} flexDirection="row" height={1} flexShrink={0}>
          <Line width={labelWidth} fg={focused ? colours.focus : colours.mutedText}>
            {index === 0 ? label : hidden > 0 ? `+${hidden}` : ""}
          </Line>
          {row.map((chip) => {
            const lead = ` ${chip.mark}`;
            const rest = ` ${chip.text} `;
            return (
              <box
                key={chip.key}
                flexDirection="row"
                flexShrink={1}
                {...given({
                  backgroundColor: focused && chip.key === cursor ? colours.selection : undefined,
                })}
                onMouseDown={() => {
                  latest.current.onCursorChange(chip.key);
                  latest.current.onFocusRequest?.();
                }}
              >
                <Line width={lineWidth(lead)} fg={chip.markColour}>
                  {lead}
                </Line>
                <Line width={lineWidth(rest)} shrink>
                  {rest}
                </Line>
              </box>
            );
          })}
        </box>
      ))}
    </kit-box>
  );
}
