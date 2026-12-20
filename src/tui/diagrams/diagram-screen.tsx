import type { MouseEvent } from "@opentui/core";
import { useMemo, useRef } from "react";
import { textWidth } from "../../core/drawing/text.ts";
import { problemLines } from "../../core/markdown/diagram/diagram.ts";
import { diagramPicture } from "../../core/markdown/diagram/picture.ts";
import type { Direction, Focus } from "../../core/markdown/diagram/scene.ts";
import { DETAIL_NAMES } from "../../core/markdown/diagram/source.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import {
  boundsOf,
  canToggle,
  focusDetail,
  focusedOn,
  focusUnder,
  highlightShown,
  levelDiagram,
  levelShown,
  markerUnder,
  sameFocus,
  shownFocus,
  sized,
  toggledNode,
  viewScene,
  wheeled,
  zoomLevels,
} from "../state/diagram-view.ts";
import { useColours, useIcons } from "../theme.tsx";
import { Canvas, type Painter } from "../widgets/canvas.tsx";
import { Line } from "../widgets/text.tsx";
import { diagramScreenNow, shownDiagram } from "./diagram-commands.ts";

const SCROLL_DIRECTIONS = new Set<string>(["up", "down", "left", "right"]);

/** What a press landed on: a mind map node's hidden-count marker, or what it would focus. */
type Pressed = { readonly marker: string } | { readonly focus: Focus };

const samePress = (a: Pressed, b: Pressed): boolean =>
  "marker" in a
    ? "marker" in b && a.marker === b.marker
    : "focus" in b && sameFocus(a.focus, b.focus);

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
  const pressed = useRef<Pressed | undefined>(undefined);

  const drawn = shown?.drawn;
  const view = shown?.view;
  const painter = useMemo((): Painter | undefined => {
    if (app === undefined || drawn === undefined || view === undefined) return undefined;
    return (width, height) => {
      const size = { width, height };
      // The level that fits depends on the size, so the scene is the one at the size painted.
      const scene = viewScene(drawn, view, size);
      // The commands pan and zoom within the size the canvas was last drawn at.
      const current = diagramScreenNow(app, screen.id);
      if (current !== undefined) {
        const now = viewScene(current.drawn, current.view, size);
        app.actions.setDiagramView(screen.id, sized(now, current.view, size));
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
  }, [app, screen.id, drawn, view, icons]);

  if (app === undefined || shown === undefined || painter === undefined) return null;

  /** The diagram as the state holds it when the event comes, never as this render saw it. */
  const now = () => diagramScreenNow(app, screen.id);
  const pressAt = (x: number, y: number): Pressed | undefined => {
    const at = now();
    if (at === undefined) return undefined;
    const marker = markerUnder(at.scene, at.view, x, y);
    return marker === null ? { focus: focusUnder(at.scene, at.view, x, y) } : { marker };
  };
  const onMouseDown = (x: number, y: number, event: MouseEvent) => {
    if (event.button !== 0) return;
    pressed.current = pressAt(x, y);
  };
  // Press and release on the same box, edge or marker, so a drag across the diagram does nothing.
  // A click on a marker, or on the focused node, collapses or expands the node.
  const onMouseUp = (x: number, y: number, event: MouseEvent) => {
    const at = now();
    const target = pressed.current;
    pressed.current = undefined;
    if (event.button !== 0 || at === undefined || target === undefined) return;
    const released = pressAt(x, y);
    if (released === undefined || !samePress(released, target)) return;
    const { scene, view, drawn } = at;
    if ("marker" in target) {
      app.actions.setDiagramView(screen.id, toggledNode(drawn, view, target.marker));
      return;
    }
    const { focus } = target;
    if (focus === null) return;
    const again = sameFocus(focus, shownFocus(scene, view)) && "box" in focus;
    const next =
      again && canToggle(drawn, view)
        ? toggledNode(drawn, view, focus.box)
        : focusedOn(scene, view, focus);
    app.actions.setDiagramView(screen.id, next);
  };
  const onMouseScroll = (event: MouseEvent) => {
    const direction = event.scroll?.direction;
    const at = now();
    if (direction === undefined || !SCROLL_DIRECTIONS.has(direction) || at === undefined) return;
    const next = wheeled(at.scene, at.view, direction as Direction, event.modifiers.shift);
    app.actions.setDiagramView(screen.id, next);
  };

  const { fence } = shown.drawn;
  const level = levelShown(shown.drawn, shown.view);
  const diagram = levelDiagram(shown.drawn, level);
  const about =
    focusDetail(shown.scene, shown.view) ??
    [...problemLines(diagram.problems, fence.line), ...diagram.notes].join(" · ");
  const levelName = zoomLevels(shown.drawn).length > 1 ? DETAIL_NAMES[level] : "";

  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <box
        flexDirection="row"
        flexShrink={0}
        height={1}
        paddingLeft={1}
        paddingRight={1}
        gap={2}
        overflow="hidden"
      >
        <Line bold grow fg={colours.accent}>
          {shown.drawn.name}
        </Line>
        {levelName === "" ? null : (
          <Line width={textWidth(levelName)} fg={colours.mutedText}>
            {levelName}
          </Line>
        )}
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
