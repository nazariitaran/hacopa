import type { BoxRenderable } from "@opentui/core";
import { type ReactNode, useMemo, useRef, useState } from "react";
import { rankMatches } from "../../core/match.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useColours } from "../theme.tsx";
import { PALETTE_LAYER, PALETTES, type RowMove } from "./commands.ts";
import { type FocusProps, useControl, useLatest } from "./controls.ts";
import { given } from "./given.ts";
import { List, type ListRow } from "./list.tsx";
import type { KitBoxRenderable } from "./renderables.ts";
import { nextIndex, type RowKey } from "./rows.tsx";
import { TextField } from "./text-field.tsx";

export interface PaletteProps<T> extends FocusProps {
  readonly title: string;
  readonly items: readonly T[];
  readonly itemKey: (item: T) => RowKey;
  /** The texts the filter matches, best first: a match in an earlier one ranks higher. */
  readonly texts: (item: T) => readonly string[];
  /** The row's text, cut to fit; `renderItem` replaces it. */
  readonly label?: (item: T) => string;
  /** The row's content after the cursor mark: one line, from the kit's `Line`s. */
  readonly renderItem?: (item: T, row: ListRow) => ReactNode;
  /** Shown in the field while it is empty. */
  readonly placeholder?: string;
  /** Shown when nothing matches. */
  readonly empty?: string;
  /** `enter`: the item under the cursor. */
  readonly onChoose: (item: T) => void;
  /** `escape`. */
  readonly onCancel: () => void;
  /** The most rows the list shows; it scrolls past them. */
  readonly rows?: number;
  /** Cells, borders included; the palette never grows past its area. */
  readonly width?: number;
}

export const PALETTE_ROWS = 12;
export const PALETTE_WIDTH = 60;

/** The cursor's item key, with the filter it was chosen under. */
interface Picked {
  readonly query: string;
  readonly key: RowKey;
}

/**
 * A text field over a list that the field's text filters and ranks. The field keeps focus: `up`,
 * `down`, `pageup` and `pagedown` move the list's cursor, `enter` chooses the item under it and
 * `escape` cancels. A new filter puts the cursor on the best match.
 */
export function Palette<T>(props: PaletteProps<T>) {
  const { title, items, itemKey, texts, focused = false, active } = props;
  const { rows = PALETTE_ROWS, width = PALETTE_WIDTH } = props;
  const colours = useColours();
  const target = useRef<KitBoxRenderable | null>(null);
  const [query, setQuery] = useState("");
  const [picked, setPicked] = useState<Picked | undefined>(undefined);
  const shown = useMemo(() => rankMatches(query, items, texts), [query, items, texts]);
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
    return {
      move(to: RowMove) {
        const { props: now, query: filter, shown: matches } = latest.current;
        if (matches.length === 0) return false;
        // The rows the list is laid out with: fewer than asked for when the palette is clipped.
        const page = Math.max(1, listBox.current?.height ?? 1);
        const next = matches[nextIndex(Math.max(0, under()), to, matches.length, page)] as T;
        setPicked({ query: filter, key: now.itemKey(next) });
        return true;
      },
      choose() {
        const { props: now, shown: matches } = latest.current;
        const item = matches[under()];
        if (item === undefined) return false;
        now.onChoose(item);
        return true;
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
      paddingRight={1}
    >
      <TextField
        value={query}
        onChange={setQuery}
        focused={focused}
        onFocusRequest={onFocusRequest}
        {...given({ placeholder: props.placeholder, active })}
      />
      <box ref={listBox} height={listRows} flexShrink={1} minHeight={1} flexDirection="column">
        <List
          items={shown}
          itemKey={itemKey}
          cursor={cursor}
          onCursorChange={(key) => setPicked({ query: latest.current.query, key })}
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
