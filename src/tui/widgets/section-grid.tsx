import type { ScrollBoxRenderable } from "@opentui/core";
import { useMemo, useRef } from "react";
import { useColours } from "../theme.tsx";
import type { FocusProps } from "./controls.ts";
import { lineWidth } from "./cut.ts";
import type { KitBoxRenderable } from "./renderables.ts";
import { useScreenSize } from "./screen-size.ts";
import { useScrollKeys } from "./scroll-text.tsx";
import { Line } from "./text.tsx";

export interface GridRow {
  readonly key: string;
  readonly label: string;
  readonly text: string;
}

export interface GridSection {
  readonly key: string;
  readonly title: string;
  readonly rows: readonly GridRow[];
}

export interface SectionGridProps extends FocusProps {
  /** Drawn in the border. */
  readonly title: string;
  readonly empty: string;
  /** Side by side while there is room, left to right and then down. */
  readonly sections: readonly GridSection[];
  /** Last, across the whole width, its rows split into the same columns. */
  readonly wide?: GridSection | undefined;
}

const GAP = 4;
const PADDING = 2;
const LABEL_GAP = 2;
/** The border, the padding and the scrollbar. */
const CHROME_WIDTH = 2 + 2 * PADDING + 1;

function chunks<T>(items: readonly T[], size: number): T[][] {
  const out: T[][] = [];
  for (let at = 0; at < items.length; at += size) out.push(items.slice(at, at + size));
  return out;
}

function arrange(sections: readonly GridSection[], wide: GridSection | undefined, count: number) {
  const rows = chunks(sections, count);
  const halves = wide === undefined ? [] : chunks(wide.rows, Math.ceil(wide.rows.length / count));
  const columns = Array.from({ length: count }, (_, at) => {
    const here = rows.flatMap((row) => row[at] ?? []);
    const all = [...here.flatMap((section) => section.rows), ...(halves[at] ?? [])];
    const label = Math.max(0, ...all.map((row) => lineWidth(row.label))) + LABEL_GAP;
    const width = Math.max(
      0,
      ...here.map((section) => lineWidth(section.title)),
      ...all.map((row) => label + lineWidth(row.text)),
    );
    return { label, width };
  });
  const heights = rows.map((row) => 1 + Math.max(...row.map((section) => section.rows.length)));
  if (wide !== undefined) heights.push(1 + (halves[0]?.length ?? 0));
  return {
    columns,
    rows,
    halves,
    width: columns.reduce((sum, column) => sum + column.width, 0) + GAP * (count - 1),
    height: heights.reduce((sum, each) => sum + each, 0) + Math.max(0, heights.length - 1),
  };
}

/** Two columns where they fit `width`, else one. */
export function layoutGrid(
  sections: readonly GridSection[],
  wide: GridSection | undefined,
  width: number,
) {
  const two = arrange(sections, wide, 2);
  return two.width <= width ? two : arrange(sections, wide, 1);
}

function Rows(props: { readonly rows: readonly GridRow[]; readonly label: number }) {
  const colours = useColours();
  return props.rows.map((row) => (
    <box key={row.key} flexDirection="row" height={1} flexShrink={0}>
      <Line width={props.label} fg={colours.mutedText}>
        {row.label}
      </Line>
      <Line grow>{row.text}</Line>
    </box>
  ));
}

/**
 * A titled box of labelled rows under headings, as wide and tall as they need. Sections that sit
 * side by side start on the same line. It has no cursor: the row keys and the wheel scroll it.
 */
export function SectionGrid(props: SectionGridProps) {
  const { title, empty, sections, wide, focused = false, active } = props;
  const colours = useColours();
  const screen = useScreenSize();
  const target = useRef<KitBoxRenderable | null>(null);
  const body = useRef<ScrollBoxRenderable | null>(null);
  useScrollKeys(target, body, active);

  // The shell leaves a cell of gutter on each side.
  const layout = layoutGrid(sections, wide, screen.width - 2 - CHROME_WIDTH);
  const nothing = sections.length === 0 && wide === undefined;

  const track = useMemo(
    () => ({
      showArrows: false,
      trackOptions: { backgroundColor: colours.surface, foregroundColor: colours.mutedText },
    }),
    [colours],
  );

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      width={Math.max(layout.width, lineWidth(empty), lineWidth(title)) + CHROME_WIDTH}
      maxWidth="100%"
      // The border and a blank line above and below the sections.
      height={Math.max(1, layout.height) + 4}
      maxHeight="100%"
      backgroundColor={colours.surface}
      border
      borderColor={focused ? colours.focus : colours.border}
      focusedBorderColor={colours.focus}
      fittedTitle={title}
      titleColor={focused ? colours.focus : colours.accent}
      flexDirection="column"
    >
      <scrollbox ref={body} flexGrow={1} flexBasis={0} verticalScrollbarOptions={track}>
        <box
          flexDirection="column"
          flexShrink={0}
          gap={1}
          paddingLeft={PADDING}
          paddingRight={PADDING}
          paddingTop={1}
          paddingBottom={1}
        >
          {nothing ? <Line fg={colours.mutedText}>{empty}</Line> : null}
          {layout.rows.map((row) => (
            <box key={row[0]?.key ?? ""} flexDirection="row" flexShrink={0} gap={GAP}>
              {row.map((section, at) => (
                <box
                  key={section.key}
                  flexDirection="column"
                  width={layout.columns[at]?.width ?? 0}
                  flexShrink={1}
                >
                  <Line bold fg={colours.accent}>
                    {section.title}
                  </Line>
                  <Rows rows={section.rows} label={layout.columns[at]?.label ?? 0} />
                </box>
              ))}
            </box>
          ))}
          {wide === undefined ? null : (
            <box flexDirection="column" flexShrink={0}>
              <Line bold fg={colours.accent}>
                {wide.title}
              </Line>
              <box flexDirection="row" flexShrink={0} gap={GAP}>
                {layout.halves.map((half, at) => (
                  <box
                    key={half[0]?.key ?? ""}
                    flexDirection="column"
                    width={layout.columns[at]?.width ?? 0}
                    flexShrink={1}
                  >
                    <Rows rows={half} label={layout.columns[at]?.label ?? 0} />
                  </box>
                ))}
              </box>
            </box>
          )}
        </box>
      </scrollbox>
    </kit-box>
  );
}
