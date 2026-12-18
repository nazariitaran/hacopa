import type { BoxRenderable, MouseEvent } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useCallback, useLayoutEffect, useRef } from "react";
import { useCommandLayer } from "../../commands/layers.tsx";
import { useTextField } from "../../editing/field.tsx";
import { useColours } from "../../theme.tsx";
import { useLatest } from "../controls.ts";
import { lineWidth } from "../cut.ts";
import { Line } from "../text.tsx";
import { editorColours } from "../text-field.tsx";
import { READER_FIND_LAYER } from "./commands.ts";
import { type FindBarDock, findBarHeight, findBarWidth } from "./reader-model.ts";

export interface FindBarProps {
  readonly query: string;
  readonly count: number;
  /** 0-based active match index, or -1 when there are no matches. */
  readonly activeIndex: number;
  /** True while the find input itself has keyboard focus (as opposed to unfocused-but-visible). */
  readonly focused: boolean;
  /** Inner viewport height of the reader; below 4 rows the box collapses to a 1-row borderless bar. */
  readonly viewportHeight: number;
  /** Inner viewport width of the reader, used to clamp the floating box's width. */
  readonly viewportWidth: number;
  /** Vertical corner dock: normally top-right, moving to bottom-right when a top match sits behind it. */
  readonly dock: FindBarDock;
  readonly active?: ReactiveMatcher | undefined;
  readonly onChange: (query: string) => void;
  readonly onFocusRequest: () => void;
}

/** Formats the occurrence badge: blank when query is empty, `0/0` on no hit, else `3/12`. */
export function findCountLabel(query: string, activeIndex: number, count: number): string {
  if (query.length === 0) return "";
  if (count === 0 || activeIndex < 0) return "0/0";
  return `${activeIndex + 1}/${count}`;
}

/**
 * Floating search box anchored to the top-right corner of `<Reader>` (or bottom-right when the
 * active match sits behind the top-right box).
 *
 * Uses a 3-row bordered box when the reader has room (`viewportHeight >= 4`) and falls back to a
 * compact 1-row borderless bar on very short readers (`fitRows` or cramped descriptions). Omits
 * `borderStyle`/`borderColor` when compact (OpenTUI's border setters re-enable borders even when
 * `border={false}`), and explicitly blurs its `<input>` on unmount.
 */
export function FindBar(props: FindBarProps) {
  const { query, count, activeIndex, focused, viewportHeight, viewportWidth, dock, active } = props;
  const colours = useColours();
  const field = useTextField("input", active);
  const box = useRef<BoxRenderable | null>(null);
  const latest = useLatest(props);

  // Blur before unmount: an unmounted `<input>` otherwise keeps `currentFocusedEditor` non-null.
  useLayoutEffect(() => {
    const input = field.ref.current;
    return () => {
      if (input?.focused) input.blur();
    };
  }, [field.ref]);

  useCommandLayer(READER_FIND_LAYER, {
    target: box,
    within: true,
    ...(active === undefined ? {} : { active }),
  });

  const onMouseDown = useCallback(
    (event: MouseEvent) => {
      event.stopPropagation();
      latest.current.onFocusRequest();
    },
    [latest],
  );

  const height = findBarHeight(viewportHeight);
  const compact = height === 1;
  const width = findBarWidth(viewportWidth);
  const badge = findCountLabel(query, activeIndex, count);
  const badgeWidth = badge.length === 0 ? 0 : lineWidth(badge);
  const noMatch = query.length > 0 && (count === 0 || activeIndex < 0);
  const borderProps = compact
    ? {}
    : {
        border: true as const,
        borderStyle: "single" as const,
        borderColor: focused ? colours.focus : colours.border,
      };

  return (
    <box
      key={compact ? "compact" : "framed"}
      ref={box}
      position="absolute"
      top={dock === "top" ? 0 : "auto"}
      bottom={dock === "bottom" ? 0 : "auto"}
      right={1}
      width={width}
      maxWidth="100%"
      height={height}
      zIndex={2}
      {...borderProps}
      backgroundColor={colours.surface}
      flexDirection="row"
      paddingLeft={1}
      paddingRight={1}
      columnGap={1}
      onMouseDown={onMouseDown}
    >
      <input
        ref={field.ref}
        keyBindings={field.keyBindings}
        focused={focused}
        value={query}
        placeholder="Find"
        {...editorColours(colours)}
        flexGrow={1}
        flexShrink={1}
        minWidth={1}
        scrollMargin={0}
        onInput={(text: string) => latest.current.onChange(text)}
      />
      {badgeWidth > 0 ? (
        <Line width={badgeWidth} align="right" fg={noMatch ? colours.warning : colours.mutedText}>
          {badge}
        </Line>
      ) : null}
    </box>
  );
}
