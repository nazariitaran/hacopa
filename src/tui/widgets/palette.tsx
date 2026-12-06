import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { type ReactNode, type RefObject, useMemo, useRef, useState } from "react";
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

/** What `enter` does: chooses the item under the cursor, or confirms what was toggled. */
type Choosing<T> =
  | {
      /** `enter` on the item under the cursor, or a click on an item's row. */
      readonly onChoose: (item: T) => void;
      readonly onConfirm?: undefined;
    }
  | {
      /** `enter`, with the item under the cursor if there is one: for a palette that picks several. */
      readonly onConfirm: (under: T | undefined) => void;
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
  /**
   * `tab` on the item under the cursor, or a click on an item's row; false when it cannot be
   * toggled, so the key goes on.
   */
  readonly onToggle?: (item: T) => boolean;
  /** `escape`. */
  readonly onCancel: () => void;
  /**
   * The keys of the items listed first, in the items' order: a multiselect's picked items. Read as
   * the palette mounts, so a row stays where it is while it is toggled.
   */
  readonly leading?: readonly RowKey[];
  /** The most rows the list shows; it scrolls past them. */
  readonly rows?: number;
  /** Cells, borders included; the palette never grows past its area. */
  readonly width?: number;
}

export const PALETTE_ROWS = 12;
export const PALETTE_WIDTH = 60;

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
interface Picked {
  readonly query: string;
  readonly key: RowKey;
}

/**
 * A text field over a list that the field's text filters and ranks. The field keeps focus: `up`,
 * `down`, `pageup` and `pagedown` move the list's cursor, `enter` chooses the item under it and
 * `escape` cancels. A new filter puts the cursor on the best match. A click chooses the item it
 * lands on. With `onToggle`, `tab` toggles the item under the cursor and a click toggles the item it
 * lands on instead, and `onConfirm` makes `enter` confirm what was toggled.
 */
export function Palette<T>(props: PaletteProps<T>) {
  const { title, items, itemKey, texts, rank, focused = false, active } = props;
  const { rows = PALETTE_ROWS, width = PALETTE_WIDTH } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Picked | undefined>(undefined);
  const [leading] = useState(() => new Set(props.leading));
  const ordered = useMemo(
    () =>
      leading.size === 0
        ? items
        : [
            ...items.filter((item) => leading.has(itemKey(item))),
            ...items.filter((item) => !leading.has(itemKey(item))),
          ],
    [items, itemKey, leading],
  );
  // The ranking keeps the order of items that match equally well, so the leading ones stay first.
  const shown = useMemo(
    () => (rank === undefined ? rankMatches(query, ordered, texts) : rank(query, ordered)),
    [query, ordered, texts, rank],
  );
  const first = shown[0];
  // A picked item that the items no longer hold would leave `enter` on a row it cannot choose.
  const kept =
    picked !== undefined &&
    picked.query === query &&
    shown.some((item) => itemKey(item) === picked.key);
  const cursor = kept ? picked.key : first === undefined ? undefined : itemKey(first);
  const listRows = Math.max(1, Math.min(items.length, rows));
  const listBox = useRef<BoxRenderable | null>(null);

  const latest = useLatest({ props, query, shown, cursor });
  const control = useMemo(() => {
    const under = () => {
      const { props: now, shown: matches, cursor: key } = latest.current;
      return matches.findIndex((item) => now.itemKey(item) === key);
    };
    // A click names its row: the cursor it moved there is not drawn yet.
    const itemAt = (key: RowKey | undefined) => {
      const { props: now, shown: matches } = latest.current;
      return key === undefined
        ? matches[under()]
        : matches.find((each) => now.itemKey(each) === key);
    };
    return {
      confirms: () => latest.current.props.onConfirm !== undefined,
      move(to: RowMove) {
        const { props: now, query: filter, shown: matches } = latest.current;
        if (matches.length === 0) return false;
        // The rows the list is laid out with: fewer than asked for when the palette is clipped.
        const page = Math.max(1, listBox.current?.height ?? 1);
        const next = matches[nextIndex(Math.max(0, under()), to, matches.length, page)] as T;
        setPicked({ query: filter, key: now.itemKey(next) });
        return true;
      },
      choose(key?: RowKey) {
        const now = latest.current.props;
        const item = itemAt(key);
        if (now.onConfirm !== undefined) {
          now.onConfirm(item);
          return true;
        }
        if (item === undefined || now.onChoose === undefined) return false;
        now.onChoose(item);
        return true;
      },
      toggle(key?: RowKey) {
        const now = latest.current.props;
        const item = itemAt(key);
        if (item === undefined || now.onToggle === undefined) return false;
        return now.onToggle(item);
      },
      cancel: () => latest.current.props.onCancel(),
    };
  }, [latest]);
  useControl(PALETTES, target, control);
  useCommandLayer(PALETTE_LAYER, { target, within: true, ...given({ active }) });

  const onFocusRequest = () => latest.current.props.onFocusRequest?.();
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
      <box ref={listBox} height={listRows} flexShrink={1} minHeight={1} flexDirection="column">
        <List
          items={shown}
          itemKey={itemKey}
          cursor={cursor}
          onCursorChange={(key) => setPicked({ query: latest.current.query, key })}
          onRowClick={(key) => {
            if (latest.current.props.onToggle === undefined) control.choose(key);
            else control.toggle(key);
          }}
          onFocusRequest={onFocusRequest}
          drawFocused={focused}
          {...given({
            label: props.label,
            renderItem: props.renderItem,
            empty: props.empty,
            active,
          })}
        />
      </box>
    </kit-box>
  );
}
