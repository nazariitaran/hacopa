import type { ReactNode } from "react";
import type { ColourToken } from "../../core/themes/tokens.ts";
import { useColours, useIcons } from "../theme.tsx";
import type { Align } from "./cut.ts";
import { given } from "./given.ts";
import { MARK_WIDTH, type RowKey, type RowsProps, RowsView, useCursorIndex } from "./rows.tsx";
import { flexLayout, Line } from "./text.tsx";

export interface Column<T> {
  readonly id: string;
  readonly title: string;
  readonly value: (row: T) => string;
  /** A fixed width. A column without one is flexible: it shares the free width with the others. */
  readonly width?: number;
  /** A flexible column's least width. */
  readonly minWidth?: number;
  /**
   * When the row has too few cells, the column gives up cells down to this width, from `width` or
   * `minWidth`, as `Line`'s `shrinkTo` does. The row is clipped at its end only once every such
   * column is down to it.
   */
  readonly shrinkTo?: number;
  readonly align?: Align | undefined;
  /** A click on the header asks for a sort unless this is false. */
  readonly sortable?: boolean;
  /** The theme colour of a cell, when not the text colour. */
  readonly tone?: (row: T) => ColourToken | undefined;
  /** Draws the cell in place of `value`'s text: one line of the kit's widgets, clipped to the column. */
  readonly cell?: (row: T) => ReactNode;
}

export type SortDirection = "ascending" | "descending";

export interface TableSort {
  readonly column: string;
  readonly direction: SortDirection;
}

export interface TableProps<T> extends RowsProps {
  /** In the order to draw them: the caller sorts. */
  readonly rows: readonly T[];
  readonly rowKey: (row: T) => RowKey;
  readonly columns: readonly Column<T>[];
  /** Marks the sorted column. */
  readonly sort?: TableSort;
  /** A click on a sortable column's header asks the caller to sort by it. */
  readonly onSortRequest?: (column: string) => void;
  readonly cursor: RowKey | undefined;
  readonly onCursorChange: (key: RowKey) => void;
  /** True for a row changed by the last manual refresh. */
  readonly isChanged?: (row: T) => boolean;
  /** False draws no row of column titles, for a table whose rows speak for themselves. */
  readonly columnTitles?: boolean;
}

const GAP = 1;
const MARK = 2;

function columnSize(column: Column<unknown>) {
  return given({ width: column.width, minWidth: column.minWidth ?? 1, shrinkTo: column.shrinkTo });
}

export function Table<T>(props: TableProps<T>) {
  const {
    rows,
    rowKey,
    columns,
    sort,
    onSortRequest,
    isChanged,
    columnTitles = true,
    ...rowsProps
  } = props;
  const colours = useColours();
  const icons = useIcons();
  const keyAt = (index: number) => rowKey(rows[index] as T);
  const cursor = useCursorIndex(keyAt, rows.length, props.cursor);

  // Fixed and least widths can add up to more than a narrow pane; the header is clipped as the rows
  // are, and a cell clips a sort mark wider than itself.
  const header = (
    <box flexDirection="row" height={1} flexShrink={0} overflow="hidden">
      <box width={MARK_WIDTH} flexShrink={0} />
      <box flexDirection="row" flexGrow={1} flexBasis={0} columnGap={GAP} overflow="hidden">
        {columns.map((column) => {
          const sorted = sort?.column === column.id;
          const tone = sorted ? colours.accent : colours.mutedText;
          const sortable = column.sortable !== false && onSortRequest !== undefined;
          const mark = sorted
            ? sort.direction === "ascending"
              ? icons.sortAscending
              : icons.sortDescending
            : "";
          return (
            <box
              key={column.id}
              flexDirection="row"
              height={1}
              overflow="hidden"
              {...flexLayout(columnSize(column as Column<unknown>))}
              {...given({ onMouseDown: sortable ? () => onSortRequest(column.id) : undefined })}
            >
              <Line grow bold fg={tone} align={column.align}>
                {column.title}
              </Line>
              {sorted && (
                <Line width={MARK} shrink fg={tone} align="right">
                  {mark}
                </Line>
              )}
            </box>
          );
        })}
      </box>
    </box>
  );

  return (
    <RowsView
      {...rowsProps}
      {...(columnTitles ? { header } : {})}
      count={rows.length}
      cursor={cursor}
      onCursor={(index) => props.onCursorChange(keyAt(index))}
      rowKey={keyAt}
      {...(isChanged === undefined ? {} : { isChanged: (index) => isChanged(rows[index] as T) })}
      renderRow={(index) => {
        const row = rows[index] as T;
        return (
          <box flexDirection="row" flexGrow={1} flexBasis={0} columnGap={GAP}>
            {columns.map((column) => {
              if (column.cell !== undefined) {
                return (
                  <box
                    key={column.id}
                    flexDirection="row"
                    height={1}
                    overflow="hidden"
                    {...flexLayout(columnSize(column as Column<unknown>))}
                  >
                    {column.cell(row)}
                  </box>
                );
              }
              const tone = column.tone?.(row);
              return (
                <Line
                  key={column.id}
                  align={column.align}
                  fg={tone === undefined ? colours.text : colours[tone]}
                  {...columnSize(column as Column<unknown>)}
                  grow={column.width === undefined}
                >
                  {column.value(row)}
                </Line>
              );
            })}
          </box>
        );
      }}
    />
  );
}
