import type { ReactNode } from "react";
import { given } from "./given.ts";
import { type RowKey, type RowsProps, RowsView, useCursorIndex } from "./rows.tsx";
import { Line } from "./text.tsx";

export interface ListRow {
  readonly index: number;
  readonly selected: boolean;
  readonly focused: boolean;
}

export interface ListProps<T> extends RowsProps {
  readonly items: readonly T[];
  readonly itemKey: (item: T) => RowKey;
  /** The row's text, cut to fit; `renderItem` replaces it. */
  readonly label?: (item: T) => string;
  /** The row's content after the cursor mark: one line, from the kit's `Line`s. */
  readonly renderItem?: (item: T, row: ListRow) => ReactNode;
  /** The key of the item under the cursor; null while the cursor is outside the list. */
  readonly cursor: RowKey | undefined | null;
  readonly onCursorChange: (key: RowKey) => void;
  /** A click on a row, after it has moved the cursor there. */
  readonly onRowClick?: (key: RowKey) => void;
}

export function List<T>(props: ListProps<T>) {
  const { items, itemKey, label, renderItem, focused = false, onRowClick, ...rows } = props;
  const keyAt = (index: number) => itemKey(items[index] as T);
  const cursor = useCursorIndex(keyAt, items.length, props.cursor);
  return (
    <RowsView
      {...rows}
      focused={focused}
      count={items.length}
      cursor={cursor}
      onCursor={(index) => props.onCursorChange(keyAt(index))}
      {...given({ onRowClick: onRowClick && ((index: number) => onRowClick(keyAt(index))) })}
      rowKey={keyAt}
      renderRow={(index, selected) => {
        const item = items[index] as T;
        if (renderItem !== undefined) return renderItem(item, { index, selected, focused });
        return <Line grow>{label?.(item) ?? String(item)}</Line>;
      }}
    />
  );
}
