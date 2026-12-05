import type { MouseEvent } from "@opentui/core";
import { useMemo, useRef } from "react";
import { problemLines } from "../../core/diagram/diagram.ts";
import { diagramPicture } from "../../core/diagram/picture.ts";
import type { Direction, Focus } from "../../core/diagram/scene.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import {
  boundsOf,
  focusDetail,
  focusedOn,
  focusUnder,
  highlightShown,
  sameFocus,
  sized,
  wheeled,
} from "../state/diagram-view.ts";
import { useColours, useIcons } from "../theme.tsx";
import { Canvas, type Painter } from "../widgets/canvas.tsx";
import { Line } from "../widgets/text.tsx";
import { diagramScreenNow, shownDiagram } from "./diagram-commands.ts";

const SCROLL_DIRECTIONS = new Set<string>(["up", "down", "left", "right"]);

/**
 * One diagram of a page: its name, what the focus says about itself (or the lines of its source it
 * does not read and its notes), and the canvas. A screen whose page or diagram is gone is closed by the state.
 */
export function DiagramScreen() {
  const app = useAppStore();
  // Read for its changes: the body, the diagram and the view all come from the state.
  useAppState();
  const { screen } = useScreen();
  const colours = useColours();
  const icons = useIcons();
  const shown = shownDiagram(app, screen);
  const pressed = useRef<Focus | undefined>(undefined);

  const scene = shown?.scene;
  const view = shown?.view;
  const painter = useMemo((): Painter | undefined => {
    if (app === undefined || scene === undefined || view === undefined) return undefined;
    return (width, height) => {
      const size = { width, height };
      // The commands pan within the size the canvas was last drawn at.
      const current = diagramScreenNow(app, screen.id);
      if (current !== undefined) {
        app.actions.setDiagramView(screen.id, sized(current.scene, current.view, size));
      }
      const { left, top } = sized(scene, view, size);
      return diagramPicture({
        scene,
        highlight: highlightShown(scene, view),
        width,
        height,
        left,
        top,
        bounds: boundsOf(scene),
        icons,
      });
    };
  }, [app, screen.id, scene, view, icons]);

  if (app === undefined || shown === undefined || painter === undefined) return null;

  /** The diagram as the state holds it when the event comes, never as this render saw it. */
  const now = () => diagramScreenNow(app, screen.id);
  const onMouseDown = (x: number, y: number, event: MouseEvent) => {
    const at = now();
    if (event.button !== 0 || at === undefined) return;
    pressed.current = focusUnder(at.scene, at.view, x, y);
  };
  // Press and release on the same box or edge, so a drag across the diagram focuses nothing.
  const onMouseUp = (x: number, y: number, event: MouseEvent) => {
    const at = now();
    const target = pressed.current;
    pressed.current = undefined;
    if (event.button !== 0 || at === undefined || target === undefined || target === null) return;
    if (!sameFocus(focusUnder(at.scene, at.view, x, y), target)) return;
    app.actions.setDiagramView(screen.id, focusedOn(at.scene, at.view, target));
  };
  const onMouseScroll = (event: MouseEvent) => {
    const direction = event.scroll?.direction;
    const at = now();
    if (direction === undefined || !SCROLL_DIRECTIONS.has(direction) || at === undefined) return;
    const next = wheeled(at.scene, at.view, direction as Direction, event.modifiers.shift);
    app.actions.setDiagramView(screen.id, next);
  };

  const { diagram, fence } = shown.drawn;
  const about =
    focusDetail(shown.scene, shown.view) ??
    [...problemLines(diagram.problems, fence.line), ...diagram.notes].join(" · ");

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <box flexShrink={0} height={1} paddingLeft={1} paddingRight={1} overflow="hidden">
        <Line bold grow fg={colours.accent}>
          {shown.drawn.name}
        </Line>
      </box>
      <box flexShrink={0} height={1} paddingLeft={1} paddingRight={1} overflow="hidden">
        <Line grow fg={colours.mutedText}>
          {about}
        </Line>
      </box>
      <Canvas
        painter={painter}
        width="100%"
        flexGrow={1}
        flexBasis={0}
        onMouseDown={onMouseDown}
        onMouseUp={onMouseUp}
        onMouseScroll={onMouseScroll}
      />
    </box>
  );
}
