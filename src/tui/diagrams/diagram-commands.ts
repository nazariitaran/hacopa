import type { Direction, Scene } from "../../core/markdown/diagram/scene.ts";
import {
  type CommandContext,
  type CommandSpec,
  FOOTER_MOVE,
  type FooterSpec,
  type LayerId,
} from "../commands/registry.ts";
import type { AppStore, Screen } from "../state/app-state.ts";
import {
  canCollapseAll,
  canExpandAll,
  canToggle,
  canZoom,
  clearedFocus,
  collapsedAll,
  type DiagramViewState,
  type DrawnDiagram,
  drawnDiagram,
  expandedAll,
  fitted,
  movedFocus,
  panned,
  panStep,
  shownFocus,
  toggledNode,
  viewScene,
  zoomed,
  zoomLevels,
} from "../state/diagram-view.ts";

export const DIAGRAM_LAYER = "page:diagram" satisfies LayerId;
export const DIAGRAM_SOURCE_LAYER = "overlay:diagram-source" satisfies LayerId;

/** A diagram screen with its page's body, its diagram and what it shows, as the state holds them now. */
export interface ShownDiagram {
  readonly app: AppStore;
  readonly screen: Screen;
  readonly pageId: number;
  readonly index: number;
  readonly body: string | null;
  readonly drawn: DrawnDiagram;
  /** What the view draws: the diagram at its level, or a mind map with its collapsed nodes. */
  readonly scene: Scene;
  readonly view: DiagramViewState;
}

/** The diagram screen on top, or the screen given, as the state holds it now. */
export function shownDiagram(app: AppStore | undefined, screen?: Screen): ShownDiagram | undefined {
  if (app === undefined) return undefined;
  const state = app.getState();
  const shown = screen ?? state.screens.at(-1);
  if (shown?.kind !== "diagram" || shown.pageId === undefined) return undefined;
  const { pageId, diagram: index = -1, diagramView: view } = shown;
  const held = state.project?.bodies.get(pageId);
  if (held === undefined || view === undefined) return undefined;
  const drawn = drawnDiagram(held.body, index);
  if (drawn === undefined) return undefined;
  const scene = viewScene(drawn, view);
  return { app, screen: shown, pageId, index, body: held.body, drawn, scene, view };
}

/** The diagram screen of that id as the state holds it now, wherever it stands on the stack. */
export function diagramScreenNow(app: AppStore, screenId: number): ShownDiagram | undefined {
  const screen = app.getState().screens.find((each) => each.id === screenId);
  return screen === undefined ? undefined : shownDiagram(app, screen);
}

/** A command that changes what the diagram on top shows; a change to nothing passes the key on. */
function viewChange(
  change: (scene: Scene, view: DiagramViewState, drawn: DrawnDiagram) => DiagramViewState,
  can: (shown: ShownDiagram) => boolean = () => true,
): Pick<CommandSpec, "available" | "run"> {
  const found = (context: CommandContext) => {
    const shown = shownDiagram(context.app());
    return shown === undefined || !can(shown) ? undefined : shown;
  };
  return {
    available: (context) => found(context) !== undefined,
    run(context) {
      const shown = found(context);
      const next = shown === undefined ? undefined : change(shown.scene, shown.view, shown.drawn);
      if (shown === undefined || next === undefined || next === shown.view) return false;
      shown.app.actions.setDiagramView(shown.screen.id, next);
    },
  };
}

const ZOOM_FOOTER: FooterSpec = { place: "view", group: "zoom", title: "Zoom", order: 2 };

const MOVES: readonly { direction: Direction; title: string }[] = [
  { direction: "left", title: "left" },
  { direction: "right", title: "right" },
  { direction: "up", title: "up" },
  { direction: "down", title: "down" },
];

export const DIAGRAM_COMMANDS: readonly CommandSpec[] = [
  ...MOVES.map(
    ({ direction, title }): CommandSpec => ({
      id: `diagram.focus-${direction}`,
      title: `Focus ${title}`,
      layer: DIAGRAM_LAYER,
      keys: [direction],
      footer: FOOTER_MOVE,
      ...viewChange((scene, view) => movedFocus(scene, view, direction)),
    }),
  ),
  ...MOVES.map(
    ({ direction, title }): CommandSpec => ({
      id: `diagram.pan-${direction}`,
      title: `Pan ${title}`,
      layer: DIAGRAM_LAYER,
      keys: [`shift+${direction}`],
      footer: { place: "view", group: "pan", title: "Pan", order: 1 },
      ...viewChange((scene, view) => {
        const { dx, dy } = panStep(view.size, direction);
        return panned(scene, view, dx, dy);
      }),
    }),
  ),
  {
    id: "diagram.toggle-node",
    title: "Collapse or expand node",
    layer: DIAGRAM_LAYER,
    keys: ["return", "space"],
    footer: { title: "Toggle", order: 1 },
    ...viewChange(
      (scene, view, drawn) => {
        const focus = shownFocus(scene, view);
        return focus !== null && "box" in focus ? toggledNode(drawn, view, focus.box) : view;
      },
      (shown) => canToggle(shown.drawn, shown.view),
    ),
  },
  {
    id: "diagram.collapse-all",
    title: "Collapse all",
    layer: DIAGRAM_LAYER,
    keys: ["c"],
    footer: { title: "Collapse all", order: 2 },
    ...viewChange(
      (_, view, drawn) => collapsedAll(drawn, view),
      (shown) => canCollapseAll(shown.drawn, shown.view),
    ),
  },
  {
    id: "diagram.expand-all",
    title: "Expand all",
    layer: DIAGRAM_LAYER,
    keys: ["e"],
    footer: { title: "Expand all", order: 2 },
    ...viewChange(
      (_, view, drawn) => expandedAll(drawn, view),
      (shown) => canExpandAll(shown.drawn, shown.view),
    ),
  },
  {
    id: "diagram.zoom-in",
    title: "More detail",
    layer: DIAGRAM_LAYER,
    keys: ["+", "="],
    footer: ZOOM_FOOTER,
    ...viewChange(
      (_, view, drawn) => zoomed(drawn, view, 1),
      (shown) => canZoom(shown.drawn, shown.view, 1),
    ),
  },
  {
    id: "diagram.zoom-out",
    title: "Less detail",
    layer: DIAGRAM_LAYER,
    keys: ["-"],
    footer: ZOOM_FOOTER,
    ...viewChange(
      (_, view, drawn) => zoomed(drawn, view, -1),
      (shown) => canZoom(shown.drawn, shown.view, -1),
    ),
  },
  {
    id: "diagram.zoom-fit",
    title: "Detail that fits",
    layer: DIAGRAM_LAYER,
    keys: ["0"],
    footer: ZOOM_FOOTER,
    ...viewChange(
      (_, view, drawn) => fitted(drawn, view),
      (shown) => zoomLevels(shown.drawn).length > 1,
    ),
  },
  {
    id: "diagram.source",
    title: "Source",
    layer: DIAGRAM_LAYER,
    keys: ["s"],
    footer: { title: "Source", order: 3 },
    available: (context) => shownDiagram(context.app()) !== undefined,
    run(context) {
      const shown = shownDiagram(context.app());
      if (shown === undefined) return false;
      shown.app.actions.pushDiagramSource(shown.pageId, shown.index);
    },
  },
  {
    id: "diagram.close-source",
    title: "Hide source",
    layer: DIAGRAM_SOURCE_LAYER,
    keys: ["s"],
    footer: { title: "Source", order: 3 },
    run(context) {
      const app = context.app();
      if (app?.getState().screens.at(-1)?.kind !== "diagram-source") return false;
      app.actions.popScreen();
    },
  },
  {
    id: "diagram.clear-focus",
    title: "Clear focus",
    layer: DIAGRAM_LAYER,
    keys: ["escape"],
    footer: { title: "Clear focus", order: 4 },
    ...viewChange(
      (_, view) => clearedFocus(view),
      (shown) => shownFocus(shown.scene, shown.view) !== null,
    ),
  },
];
