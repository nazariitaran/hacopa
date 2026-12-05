import type { BoxRenderable } from "@opentui/core";
import { useCallback, useState } from "react";
import { DESCRIPTION_WIDTH } from "../plans/description-screen.tsx";
import { useAppState } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { drawnDiagram } from "../state/diagram-view.ts";
import { useColours } from "../theme.tsx";
import { Reader } from "../widgets/markdown/reader.tsx";

const KEEP_FOCUS = () => {};

/** The source as a fenced block with no language, its fence longer than any backtick run in it. */
export function sourceBlock(source: string): string {
  const longest = Math.max(2, ...[...source.matchAll(/`+/g)].map((run) => run[0].length));
  const fence = "`".repeat(longest + 1);
  return `${fence}\n${source}\n${fence}`;
}

/**
 * The `diagram-source` overlay: the mermaid fence a diagram is drawn from, in a reader over the
 * diagram, as tall as it needs and the page area allows. The state closes it with its diagram.
 */
export function DiagramSourceScreen() {
  const state = useAppState();
  const { screen, isTop, active } = useScreen();
  const colours = useColours();
  const [rows, setRows] = useState<number | undefined>(undefined);
  const onSize = useCallback(function (this: BoxRenderable) {
    if (this.height > 0) setRows((was) => (was === this.height ? was : this.height));
  }, []);
  const held = screen.pageId === undefined ? undefined : state?.project?.bodies.get(screen.pageId);
  const drawn = held === undefined ? undefined : drawnDiagram(held.body, screen.diagram ?? -1);
  if (drawn === undefined) return null;
  return (
    <box
      width="100%"
      height="100%"
      alignItems="center"
      justifyContent="center"
      onSizeChange={onSize}
    >
      <box
        width={DESCRIPTION_WIDTH}
        maxWidth="100%"
        maxHeight="100%"
        backgroundColor={colours.surface}
        flexDirection="column"
      >
        {rows === undefined ? null : (
          <Reader
            title={`${drawn.name} · source`}
            body={sourceBlock(drawn.fence.source)}
            readOnly
            fitRows={rows}
            focused={isTop}
            onFocusRequest={KEEP_FOCUS}
            active={active}
          />
        )}
      </box>
    </box>
  );
}
