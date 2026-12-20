import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, type RefObject, useLayoutEffect, useMemo, useRef, useState } from "react";
import { rankMatches } from "../../core/match.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { PALETTE_LAYER, PALETTE_TOGGLE_LAYER, PALETTES, type RowMove } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import { List, type ListRow } from "./list.tsx";
import type { KitBoxRenderable } from "./renderables.ts";
import { nextIndex, type RowKey } from "./rows.tsx";
import { TextField } from "./text-field.tsx";

/** How the filter ranks the items: by their texts with `rankMatches()`, or by a function of its own. */
type Ranking<T> =
  | {
      /** The texts the filter matches, best first: a match in an earlier one ranks higher. */
      readonly texts: (item: T) => readonly string[];
      readonly rank?: undefined;
    }
  | {
      /** The items the filter's text matches, best first. */
      readonly rank: (query: string, items: readonly T[]) => readonly T[];
      readonly texts?: undefined;
    };

/** Whether the palette chooses one item or picks several, by `enter` or a click on an item's row. */
type Choosing<T> =
  | {
      readonly onChoose: (item: T) => void;
      readonly onToggle?: undefined;
      readonly picked?: undefined;
    }
  | {
      /** Picks or drops the item (`tab` does too); false when it cannot be picked. */
      readonly onToggle: (item: T) => boolean;
      /** The keys of the picked items, in the order they show. */
      readonly picked: readonly RowKey[];
      readonly onChoose?: undefined;
    };

export type PaletteProps<T> = FocusProps & Ranking<T> & Choosing<T> & PaletteOptions<T>;

interface PaletteOptions<T> {
  readonly title: string;
  readonly items: readonly T[];
  readonly itemKey: (item: T) => RowKey;
  /** The row's text, cut to fit; `renderItem` replaces it. */
  readonly label?: (item: T) => string;
  /** The row's content after the cursor mark: one line, from the kit's `Line`s. */
  readonly renderItem?: (item: T, row: ListRow) => ReactNode;
  /** Shown in the field while it is empty. */
  readonly placeholder?: string;
  /** Shown when nothing matches. */
  readonly empty?: string;
  /** `escape`. */
  readonly onClose: () => void;
  /** The most rows the list shows; it scrolls past them. */
  readonly rows?: number;
  /** Cells, borders included; the palette never grows past its area. */
  readonly width?: number;
}

export const PALETTE_ROWS = 12;
export const PALETTE_WIDTH = 60;
/** The share of the rows the picked items take at most while others need the room. */
const PICKED_SHARE = 1 / 3;

const NONE_PICKED: readonly RowKey[] = [];

function ToggleKeys(props: {
  target: RefObject<KitBoxRenderable | null>;
  active: ReactiveMatcher | undefined;
}) {
  useCommandLayer(PALETTE_TOGGLE_LAYER, {
    target: props.target,
    within: true,
    ...given({ active: props.active }),
  });
  return null;
}

/** The cursor's item key, with the filter it was chosen under. */
interface Cursor {
  readonly query: string;
  readonly key: RowKey;
}

/**
 * A text field over a list that the field's text filters and ranks. The field keeps focus: `up`,
 * `down`, `pageup` and `pagedown` move the list's cursor, `enter` chooses the item under it and
 * `escape` closes. A new filter puts the cursor on the best match. A click chooses the item it
 * lands on. With `onToggle`, both pick or drop the item instead and the palette stays open; the
 * picked items stay above the others, whatever the filter and the scroll.
 */
export function Palette<T>(props: PaletteProps<T>) {
  const { title, items, itemKey, texts, rank, focused = false, active } = props;
  const { rows = PALETTE_ROWS, width = PALETTE_WIDTH } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const [query, setQuery] = useState("");
  const [at, setAt] = useState<Cursor | undefined>(undefined);
  const pickedKeys = props.picked ?? NONE_PICKED;
  const picked = useMemo(
    () =>
      pickedKeys.flatMap((key) => {
        const item = items.find((each) => itemKey(each) === key);
        return item === undefined ? [] : [item];
      }),
    [items, itemKey, pickedKeys],
  );
  const matches = useMemo(
    () => (rank === undefined ? rankMatches(query, items, texts) : rank(query, items)),
    [query, items, texts, rank],
  );
  const others = useMemo(() => {
    if (picked.length === 0) return matches;
    const keys = new Set(picked.map(itemKey));
    return matches.filter((item) => !keys.has(itemKey(item)));
  }, [matches, picked, itemKey]);
  const shown = useMemo(() => [...picked, ...others], [picked, others]);
  // A picked item comes under the cursor by itself only when nothing else matches, so `enter` after
  // a filter adds rather than drops.
  const first = others[0] ?? matches[0];
  // A cursor on an item no longer shown would leave `enter` on a row it cannot choose.
  const kept =
    at !== undefined && at.query === query && shown.some((item) => itemKey(item) === at.key);
  const cursor = kept ? at.key : first === undefined ? undefined : itemKey(first);
  const listRows = Math.max(1, Math.min(items.length, rows));
  const pickedRows = Math.min(
    picked.length,
    Math.max(1, Math.floor(rows * PICKED_SHARE), listRows - (items.length - picked.length)),
  );
  const pickedBox = useRef<BoxRenderable | null>(null);
  const othersBox = useRef<BoxRenderable | null>(null);

  const latest = useLatest({ props, query, matches, others, shown, picked });
  // Set as a key moves it too, so keys that come before the next render start from there.
  const cursorNow = useRef(cursor);
  useLayoutEffect(() => {
    cursorNow.current = cursor;
  });
  const control = useMemo(() => {
    const under = () => {
      const { props: now, shown: all } = latest.current;
      return all.findIndex((item) => now.itemKey(item) === cursorNow.current);
    };
    // A click names its row: the cursor it moved there is not drawn yet.
    const itemAt = (key: RowKey | undefined) => {
      const { props: now, shown: all } = latest.current;
      return key === undefined ? all[under()] : all.find((each) => now.itemKey(each) === key);
    };
    const putCursor = (key: RowKey) => {
      cursorNow.current = key;
      setAt({ query: latest.current.query, key });
    };
    /**
     * The toggled item leaves its place, so the cursor goes to its neighbour among the picked or the
     * others. With none that the filter matches, it follows the item, so `enter` again undoes it.
     */
    const moveOff = (item: T) => {
      const { props: now, matches: found, others: rest, picked: top } = latest.current;
      const group = rest.includes(item)
        ? rest
        : found.includes(item)
          ? top.filter((each) => found.includes(each))
          : top;
      const index = group.indexOf(item);
      putCursor(now.itemKey(group[index + 1] ?? group[index - 1] ?? item));
    };
    const toggle = (key?: RowKey) => {
      const item = itemAt(key);
      if (item === undefined || latest.current.props.onToggle?.(item) !== true) return false;
      moveOff(item);
      return true;
    };
    return {
      picksSeveral: () => latest.current.props.onToggle !== undefined,
      move(to: RowMove) {
        const { props: now, shown: all, picked: top } = latest.current;
        if (all.length === 0) return false;
        // The rows the list is laid out with: fewer than asked for when the palette is clipped.
        const from = under();
        const part = from < top.length ? pickedBox : othersBox;
        const page = Math.max(1, part.current?.height ?? 1);
        const next = all[from < 0 ? 0 : nextIndex(from, to, all.length, page)] as T;
        putCursor(now.itemKey(next));
        return true;
      },
      choose(key?: RowKey) {
        const now = latest.current.props;
        if (now.onToggle !== undefined) {
          toggle(key);
          return true;
        }
        const item = itemAt(key);
        if (item === undefined) return false;
        now.onChoose(item);
        return true;
      },
      toggle,
      putCursor,
      close: () => latest.current.props.onClose(),
    };
  }, [latest]);
  useControl(PALETTES, target, control);
  useCommandLayer(PALETTE_LAYER, { target, within: true, ...given({ active }) });

  const onFocusRequest = () => latest.current.props.onFocusRequest?.();
  const list = (part: readonly T[], empty: string | undefined) => (
    <List
      items={part}
      itemKey={itemKey}
      cursor={part.some((item) => itemKey(item) === cursor) ? cursor : null}
      onCursorChange={control.putCursor}
      onRowClick={(key) => void control.choose(key)}
      onFocusRequest={onFocusRequest}
      drawFocused={focused}
      {...given({ label: props.label, renderItem: props.renderItem, empty, active })}
    />
  );
  return (
    <kit-box
      ref={target}
      border
      fittedTitle={title}
      borderColor={focused ? colours.focus : colours.border}
      titleColor={focused ? colours.focus : colours.accent}
      backgroundColor={colours.surface}
      width={width}
      maxWidth="100%"
      maxHeight="100%"
      flexDirection="column"
      flexShrink={0}
      paddingLeft={1}
    >
      {props.onToggle === undefined ? null : <ToggleKeys target={target} active={active} />}
      {/* The list brings its own cell before the border, beside its scrollbar, as in help. */}
      {/* A blank row under the field keeps the cursor's row from reading as part of the filter. */}
      <box flexDirection="column" flexShrink={0} paddingRight={1} paddingBottom={1}>
        <TextField
          value={query}
          onChange={setQuery}
          focused={focused}
          onFocusRequest={onFocusRequest}
          {...given({ placeholder: props.placeholder, active })}
        />
      </box>
      <box height={listRows} flexShrink={1} minHeight={1} flexDirection="column">
        {picked.length === 0 ? null : (
          // Keyed by its first item, so a new pick shows at the top of a section scrolled down.
          <box
            key={itemKey(picked[0] as T)}
            ref={pickedBox}
            height={pickedRows}
            flexShrink={1}
            minHeight={1}
            flexDirection="column"
          >
            {list(picked, undefined)}
          </box>
        )}
        {listRows === pickedRows && (matches.length > 0 || listRows === 1) ? null : (
          <box ref={othersBox} flexGrow={1} flexBasis={0} minHeight={1} flexDirection="column">
            {list(others, matches.length === 0 ? props.empty : "")}
          </box>
        )}
      </box>
    </kit-box>
  );
}
