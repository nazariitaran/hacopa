import { plainLine } from "../../core/drawing/picture.ts";
import { textWidth } from "../../core/drawing/text.ts";
import { type Diagram, diagramOf } from "../../core/markdown/diagram/diagram.ts";
import { type MermaidFence, mermaidFences } from "../../core/markdown/diagram/fences.ts";
import type { Mindmap } from "../../core/markdown/diagram/mindmap.ts";
import { mindmapScene } from "../../core/markdown/diagram/mindmap-scene.ts";
import { diagramCues } from "../../core/markdown/diagram/picture.ts";
import {
  boxAt,
  type Direction,
  edgeAt,
  type Focus,
  focusRect,
  type Highlight,
  highlightOf,
  neighbourBox,
  type Rect,
  type Scene,
  type SceneBox,
  type SceneEdge,
  sceneBounds,
} from "../../core/markdown/diagram/scene.ts";
import {
  type Detail,
  DIAGRAM_KIND_NAMES,
  DIAGRAM_LIMITS,
  ZOOM_LEVELS,
} from "../../core/markdown/diagram/source.ts";
import { parsePage } from "../../core/markdown/segments.ts";
import { panStep, type ViewSize, WHEEL_COLUMNS, WHEEL_ROWS } from "./plan-view.ts";

// The diagram view's state and its pure moves. A page's fences and each fence's scene are kept by
// their text, and a scene's highlights and bounds per scene, so a move or a pan parses, lays out
// and routes nothing; a paint draws only the window.

export { panStep };

/** What a diagram screen shows of its diagram; it lasts while the screen shows that diagram. */
export interface DiagramViewState {
  /** The focused box or edge; one gone from the scene counts as none. */
  readonly focus: Focus;
  /** The scene cell drawn in the canvas's top-left corner; the sticky rows stay above `top`. */
  readonly left: number;
  readonly top: number;
  /** The wheel's pan not yet a whole cell. */
  readonly wheelX: number;
  readonly wheelY: number;
  /** The canvas's size as last drawn; null before the first draw. */
  readonly size: ViewSize | null;
  /** A mind map's nodes drawn without their descendants, by id. */
  readonly collapsed: ReadonlySet<string>;
  /** The zoom level chosen; null for the most detailed that fits the canvas. */
  readonly level: Detail | null;
}

/** A fence of a page whose diagram is drawn. */
export interface DrawnDiagram {
  readonly fence: MermaidFence;
  readonly diagram: Diagram;
  readonly scene: Scene;
  /** The diagram's title, else its kind. */
  readonly name: string;
}

/** Bodies and fence sources are kept by text: a refresh reads a new string for the same page. */
const KEPT_PAGES = 8;
const KEPT_DIAGRAMS = 16;
const fencesByBody = new Map<string, readonly MermaidFence[]>();
const diagramsBySource = new Map<string, Diagram>();
const diagramsByFence = new WeakMap<MermaidFence, Diagram>();
const drawnByFence = new WeakMap<MermaidFence, DrawnDiagram | null>();
const highlights = new WeakMap<Scene, Map<string, Highlight>>();
const foldedScenes = new WeakMap<Mindmap, WeakMap<ReadonlySet<string>, Scene>>();
const levelDiagrams = new WeakMap<Diagram, Map<Detail, Diagram>>();
const fits = new WeakMap<Diagram, Map<string, Detail>>();
const bounds = new WeakMap<Scene, Rect>();

/** The value kept for the key, made once and kept among the last `most` used. */
function kept<T>(cache: Map<string, T>, key: string, most: number, make: () => T): T {
  const held = cache.get(key);
  if (held !== undefined) {
    cache.delete(key);
    cache.set(key, held);
    return held;
  }
  const made = make();
  cache.set(key, made);
  if (cache.size > most) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  return made;
}

/** The page's mermaid fences in document order, as the reader numbers them. */
export function pageFences(body: string | null): readonly MermaidFence[] {
  if (body === null) return [];
  return kept(fencesByBody, body, KEPT_PAGES, () => mermaidFences(parsePage(body)));
}

/**
 * The fence's diagram, kept with the fence and by source for a page read again.
 */
function fenceDiagram(fence: MermaidFence): Diagram {
  let diagram = diagramsByFence.get(fence);
  if (diagram === undefined) {
    diagram = kept(diagramsBySource, fence.source, KEPT_DIAGRAMS, () => diagramOf(fence.source));
    diagramsByFence.set(fence, diagram);
  }
  return diagram;
}

export function diagramName(diagram: Diagram): string {
  const title = plainLine(diagram.title ?? "").trim();
  if (title !== "") return title;
  return diagram.kind === null ? "Diagram" : DIAGRAM_KIND_NAMES[diagram.kind];
}

/**
 * The diagram of the page's fence at that index, when there is one and it is drawn; the same object
 * while the fence is kept, so a painter made for it lasts across renders.
 */
export function drawnDiagram(body: string | null, index: number): DrawnDiagram | undefined {
  const fence = pageFences(body)[index];
  if (fence === undefined) return undefined;
  const held = drawnByFence.get(fence);
  if (held !== undefined) return held ?? undefined;
  const diagram = fenceDiagram(fence);
  const scene = diagram.scene;
  const drawn = scene === null ? null : { fence, diagram, scene, name: diagramName(diagram) };
  drawnByFence.set(fence, drawn);
  return drawn ?? undefined;
}

const NOTHING_COLLAPSED: ReadonlySet<string> = new Set();

/** A new view: nothing focused or collapsed, at full detail, at the scene's top-left corner. */
export function diagramViewStart(): DiagramViewState {
  return {
    focus: null,
    left: 0,
    top: 0,
    wheelX: 0,
    wheelY: 0,
    size: null,
    collapsed: NOTHING_COLLAPSED,
    level: "full",
  };
}

/** The diagram's zoom levels, most detailed first. */
export function zoomLevels(drawn: DrawnDiagram): readonly Detail[] {
  const { kind } = drawn.diagram;
  return kind === null ? ["full"] : ZOOM_LEVELS[kind];
}

/** The diagram drawn at that level, kept with the diagram. */
export function levelDiagram(drawn: DrawnDiagram, level: Detail): Diagram {
  if (level === "full") return drawn.diagram;
  let byLevel = levelDiagrams.get(drawn.diagram);
  if (byLevel === undefined) {
    byLevel = new Map();
    levelDiagrams.set(drawn.diagram, byLevel);
  }
  let diagram = byLevel.get(level);
  if (diagram === undefined) {
    diagram = diagramOf(drawn.fence.source, level);
    byLevel.set(level, diagram);
  }
  return diagram;
}

function levelScene(drawn: DrawnDiagram, level: Detail): Scene {
  return levelDiagram(drawn, level).scene ?? drawn.scene;
}

/**
 * The most detailed level whose scene fits the size; else the one with the fewest columns and rows
 * past it, the most detailed on a tie, since a level is not sure to be smaller. Kept per size.
 */
function fittingLevel(drawn: DrawnDiagram, size: ViewSize): Detail {
  const levels = zoomLevels(drawn);
  if (levels.length === 1) return levels[0] ?? "full";
  let bySize = fits.get(drawn.diagram);
  if (bySize === undefined) {
    bySize = new Map();
    fits.set(drawn.diagram, bySize);
  }
  const key = `${size.width}x${size.height}`;
  let level = bySize.get(key);
  if (level === undefined) {
    let past = Number.POSITIVE_INFINITY;
    for (const each of levels) {
      const b = boundsOf(levelScene(drawn, each));
      const over = Math.max(0, b.w - size.width) + Math.max(0, b.h - size.height);
      if (over < past) {
        level = each;
        past = over;
      }
      if (over === 0) break;
    }
    level ??= "full";
    bySize.set(key, level);
  }
  return level;
}

/**
 * The level the view draws at that size: the one chosen while the diagram has it (an edit can
 * change its kind), else the one that fits; full before the first draw.
 */
export function levelShown(
  drawn: DrawnDiagram,
  view: DiagramViewState,
  size: ViewSize | null = view.size,
): Detail {
  if (view.level !== null && zoomLevels(drawn).includes(view.level)) return view.level;
  return size === null ? "full" : fittingLevel(drawn, size);
}

/**
 * The scene the view draws at that size: a mind map laid out with its collapsed nodes, kept per
 * collapsed set, else the diagram at the level shown.
 */
export function viewScene(
  drawn: DrawnDiagram,
  view: DiagramViewState,
  size: ViewSize | null = view.size,
): Scene {
  const { mindmap } = drawn.diagram;
  if (mindmap === undefined) return levelScene(drawn, levelShown(drawn, view, size));
  if (view.collapsed.size === 0) return drawn.scene;
  let byCollapsed = foldedScenes.get(mindmap);
  if (byCollapsed === undefined) {
    byCollapsed = new WeakMap();
    foldedScenes.set(mindmap, byCollapsed);
  }
  let scene = byCollapsed.get(view.collapsed);
  if (scene === undefined) {
    // Collapsing only takes boxes away, so the scene fits wherever the whole map did.
    scene = mindmapScene(mindmap, view.collapsed, DIAGRAM_LIMITS.cells) ?? drawn.scene;
    byCollapsed.set(view.collapsed, scene);
  }
  return scene;
}

function boxOf(scene: Scene, id: string): SceneBox | undefined {
  return scene.boxes.find((box) => box.id === id && box.selectable);
}

function edgeOf(scene: Scene, id: string): SceneEdge | undefined {
  return scene.edges.find((edge) => edge.id === id && edge.selectable);
}

/** The view's focus while the scene holds it, else none: a write can take a box away. */
export function shownFocus(scene: Scene, view: DiagramViewState): Focus {
  const { focus } = view;
  if (focus === null) return null;
  const held = "box" in focus ? boxOf(scene, focus.box) : edgeOf(scene, focus.edge);
  return held === undefined ? null : focus;
}

function focusKey(focus: Focus): string {
  if (focus === null) return "";
  return "box" in focus ? `b:${focus.box}` : `e:${focus.edge}`;
}

export function sameFocus(a: Focus, b: Focus): boolean {
  return focusKey(a) === focusKey(b);
}

/** What the focus lights, kept per scene and focus. */
export function highlightShown(scene: Scene, view: DiagramViewState): Highlight {
  const focus = shownFocus(scene, view);
  let byFocus = highlights.get(scene);
  if (byFocus === undefined) {
    byFocus = new Map();
    highlights.set(scene, byFocus);
  }
  const key = focusKey(focus);
  let highlight = byFocus.get(key);
  if (highlight === undefined) {
    highlight = highlightOf(scene, focus);
    byFocus.set(key, highlight);
  }
  return highlight;
}

export function boundsOf(scene: Scene): Rect {
  let rect = bounds.get(scene);
  if (rect === undefined) {
    rect = sceneBounds(scene);
    bounds.set(scene, rect);
  }
  return rect;
}

/** The pan kept inside the part of the scene anything is drawn in, at that size. */
export function clampedPan(
  scene: Scene,
  pan: { readonly left: number; readonly top: number },
  size: ViewSize,
): { readonly left: number; readonly top: number } {
  const b = boundsOf(scene);
  const clamp = (value: number, min: number, max: number) =>
    Math.max(min, Math.min(Math.max(min, max), Math.round(value)));
  return {
    left: clamp(pan.left, b.x, b.x + b.w - size.width),
    top: clamp(pan.top, b.y, b.y + b.h - size.height),
  };
}

/** The pan as drawn: the stored one, kept inside the scene as it is now. */
export function drawnPan(
  scene: Scene,
  view: DiagramViewState,
): { readonly left: number; readonly top: number } {
  return view.size === null ? view : clampedPan(scene, view, view.size);
}

/** The view with its pan clamped and, when the focus is out of sight, centred on it. */
function revealed(scene: Scene, view: DiagramViewState): DiagramViewState {
  const size = view.size;
  if (size === null) return view;
  const focus = shownFocus(scene, view);
  const rect = focusRect(scene, focus);
  let { left, top } = drawnPan(scene, view);
  if (rect !== null) {
    const cues = diagramCues(scene, boundsOf(scene), {
      left,
      top,
      width: size.width,
      height: size.height,
    });
    const leftCue = cues.left >= 0 ? 1 : 0;
    const rightCue = cues.right >= 0 ? 1 : 0;
    if (rect.x < left + leftCue || rect.x + rect.w > left + size.width - rightCue) {
      left = Math.round(rect.x + rect.w / 2 - size.width / 2);
    }
    // A participant stays on the top rows wherever the view is panned.
    const sticky = focus !== null && "box" in focus && boxOf(scene, focus.box)?.sticky === true;
    // Panned down, the row under the sticky rows is a divider (or top cue when non-sticky); a focus
    // is brought inside any overflow cues.
    const divider = scene.stickyTop > 0 ? 1 : 0;
    const first = top + scene.stickyTop + (cues.top >= 0 ? 1 : 0);
    const last = top + size.height - (cues.bottom >= 0 ? 1 : 0);
    if (!sticky && (rect.y < first || rect.y + rect.h > last)) {
      top = Math.round(rect.y + rect.h / 2 - (size.height + scene.stickyTop + divider) / 2);
    }
  }
  return { ...view, ...clampedPan(scene, { left, top }, size) };
}

/** Focuses the box or edge and brings it into sight. */
export function focusedOn(scene: Scene, view: DiagramViewState, focus: Focus): DiagramViewState {
  return revealed(scene, { ...view, focus });
}

const centre = (box: SceneBox) => ({ x: box.x + box.w / 2, y: box.y + box.h / 2 });

/** The end of the edge that lies that way, the head's on a tie. */
function endToward(scene: Scene, edge: SceneEdge, direction: Direction): string | null {
  const from = edge.from === null ? undefined : boxOf(scene, edge.from);
  const to = edge.to === null ? undefined : boxOf(scene, edge.to);
  if (from === undefined || to === undefined) return (to ?? from)?.id ?? null;
  const a = centre(from);
  const b = centre(to);
  const ahead =
    direction === "left"
      ? a.x < b.x
      : direction === "right"
        ? a.x > b.x
        : direction === "up"
          ? a.y < b.y
          : a.y > b.y;
  return ahead ? from.id : to.id;
}

/** A sequence diagram's next message up or down; from a participant, its first or last one. */
function messageStep(scene: Scene, focus: Focus, direction: "up" | "down"): Focus {
  const messages = scene.edges.filter((edge) => edge.selectable);
  if (focus !== null && "edge" in focus) {
    const at = messages.findIndex((edge) => edge.id === focus.edge);
    const next = messages[at + (direction === "down" ? 1 : -1)];
    return next === undefined ? focus : { edge: next.id };
  }
  const own =
    focus === null
      ? messages
      : messages.filter((edge) => edge.from === focus.box || edge.to === focus.box);
  const next = focus === null || direction === "down" ? own[0] : own.at(-1);
  return next === undefined ? focus : { edge: next.id };
}

/**
 * The focus one arrow moves to. Boxes: the nearest box that way, or the first with none focused;
 * from an edge, its end that way. A sequence diagram's up and down walk its messages.
 */
function nextFocus(scene: Scene, focus: Focus, direction: Direction): Focus {
  if (scene.navigation === "messages" && (direction === "up" || direction === "down")) {
    return messageStep(scene, focus, direction);
  }
  if (focus !== null && "edge" in focus) {
    const edge = edgeOf(scene, focus.edge);
    const end = edge === undefined ? null : endToward(scene, edge, direction);
    if (end !== null) return { box: end };
  }
  const from = focus !== null && "box" in focus ? focus.box : null;
  const to = neighbourBox(scene, from, direction);
  return to === null ? focus : { box: to };
}

/** Moves the focus one arrow's way; the same view when it stays where it is. */
export function movedFocus(
  scene: Scene,
  view: DiagramViewState,
  direction: Direction,
): DiagramViewState {
  const from = shownFocus(scene, view);
  const to = nextFocus(scene, from, direction);
  if (to === null || sameFocus(to, from)) return view;
  return focusedOn(scene, view, to);
}

export function clearedFocus(view: DiagramViewState): DiagramViewState {
  return view.focus === null ? view : { ...view, focus: null };
}

/** Pans by whole cells, from the pan as drawn; the same view when it cannot move. */
export function panned(
  scene: Scene,
  view: DiagramViewState,
  dx: number,
  dy: number,
): DiagramViewState {
  const size = view.size;
  if (size === null) return view;
  const from = clampedPan(scene, view, size);
  const pan = clampedPan(scene, { left: from.left + dx, top: from.top + dy }, size);
  return pan.left === view.left && pan.top === view.top ? view : { ...view, ...pan };
}

/**
 * One wheel event: its part of a cell is summed with the ones before, and the view pans by the
 * whole cells the sum holds. `shift` turns a vertical wheel sideways.
 */
export function wheeled(
  scene: Scene,
  view: DiagramViewState,
  direction: Direction,
  shift: boolean,
): DiagramViewState {
  const sideways = direction === "left" || direction === "right" || shift;
  const sign = direction === "down" || direction === "right" ? 1 : -1;
  const wheelX = view.wheelX + (sideways ? sign * WHEEL_COLUMNS : 0);
  const wheelY = view.wheelY + (sideways ? 0 : sign * WHEEL_ROWS);
  const dx = Math.trunc(wheelX);
  const dy = Math.trunc(wheelY);
  const moved = panned(scene, view, dx, dy);
  return { ...moved, wheelX: wheelX - dx, wheelY: wheelY - dy };
}

/**
 * The view as drawn at that size: the size kept and the pan kept inside the scene, which a resize or
 * a write can call for. The same view when neither changes.
 */
export function sized(scene: Scene, view: DiagramViewState, size: ViewSize): DiagramViewState {
  const pan = clampedPan(scene, view, size);
  const sameSize = view.size?.width === size.width && view.size.height === size.height;
  if (sameSize && pan.left === view.left && pan.top === view.top) return view;
  return { ...view, size: sameSize ? view.size : size, ...pan };
}

/** Whether a cell of the canvas is off it or holds an overflow cue. */
function offOrCue(scene: Scene, view: DiagramViewState, x: number, y: number): boolean {
  if (x < 0 || y < 0) return true;
  if (view.size === null) return false;
  const { left, top } = drawnPan(scene, view);
  const cues = diagramCues(scene, boundsOf(scene), {
    left,
    top,
    width: view.size.width,
    height: view.size.height,
  });
  return x === cues.left || x === cues.right || y === cues.top || y === cues.bottom;
}

/** The box or edge under a cell of the canvas, or none on an overflow cue, divider or gap. */
export function focusUnder(scene: Scene, view: DiagramViewState, x: number, y: number): Focus {
  if (offOrCue(scene, view, x, y)) return null;
  const { left, top } = drawnPan(scene, view);
  const sx = x + left;
  if (y < scene.stickyTop) {
    const box = boxAt(scene, sx, y, true);
    return box === null ? null : { box: box.id };
  }
  if (y === scene.stickyTop && top > 0 && scene.stickyTop > 0) return null;
  const sy = y + top;
  const box = boxAt(scene, sx, sy);
  if (box !== null) return { box: box.id };
  const edge = edgeAt(scene, sx, sy);
  return edge === null ? null : { edge: edge.id };
}

/** What the focused box or edge says about itself: its detail, else its text. */
export function focusDetail(scene: Scene, view: DiagramViewState): string | null {
  const focus = shownFocus(scene, view);
  if (focus === null) return null;
  if ("box" in focus) {
    const box = boxOf(scene, focus.box);
    return box?.detail ?? box?.lines.map((line) => line.text).join(" ") ?? null;
  }
  const edge = edgeOf(scene, focus.edge);
  return edge?.detail ?? edge?.label?.text ?? null;
}

/** The mind map node of a box id, with its index, when the diagram is a mind map. */
function mindmapNode(drawn: DrawnDiagram, id: string) {
  const nodes = drawn.diagram.mindmap?.nodes;
  const k = Number(id.slice(1));
  const node = nodes?.[k];
  return node === undefined || node.id !== id ? undefined : { node, k };
}

/** Whether the focus is a mind map node that can collapse or expand. */
export function canToggle(drawn: DrawnDiagram, view: DiagramViewState): boolean {
  const focus = shownFocus(viewScene(drawn, view), view);
  if (focus === null || !("box" in focus)) return false;
  return (mindmapNode(drawn, focus.box)?.node.children.length ?? 0) > 0;
}

/** Nodes with children below the root: what collapse-all collapses. */
function branchIds(mindmap: Mindmap): string[] {
  return mindmap.nodes
    .filter((node) => node.depth > 0 && node.children.length > 0)
    .map((node) => node.id);
}

export function canCollapseAll(drawn: DrawnDiagram, view: DiagramViewState): boolean {
  const { mindmap } = drawn.diagram;
  return mindmap !== undefined && branchIds(mindmap).some((id) => !view.collapsed.has(id));
}

/** Whether a node the view collapses has children: an id kept from before an edit may have none. */
export function canExpandAll(drawn: DrawnDiagram, view: DiagramViewState): boolean {
  if (view.collapsed.size === 0) return false;
  return [...view.collapsed].some((id) => (mindmapNode(drawn, id)?.node.children.length ?? 0) > 0);
}

/**
 * The view with other nodes collapsed, laid out again: the focus moves to the nearest node still
 * shown, and stays where it was on screen, or comes into sight; with nothing focused, the root stays.
 */
function refolded(
  drawn: DrawnDiagram,
  view: DiagramViewState,
  collapsed: ReadonlySet<string>,
  focus: Focus,
): DiagramViewState {
  const { mindmap } = drawn.diagram;
  if (mindmap === undefined) return view;
  const before = viewScene(drawn, view);
  // A focus kept from before an edit may name no node now.
  const held = shownFocus(before, { ...view, focus });
  const shownFocusNow = held === null ? null : shownNode(mindmap, collapsed, held);
  const next: DiagramViewState = { ...view, collapsed, focus: shownFocusNow };
  const after = viewScene(drawn, next);
  const anchor =
    shownFocusNow !== null && "box" in shownFocusNow ? shownFocusNow.box : mindmap.nodes[0]?.id;
  const was = anchor === undefined ? undefined : boxOf(before, anchor);
  const now = anchor === undefined ? undefined : boxOf(after, anchor);
  if (view.size === null || was === undefined || now === undefined) return next;
  const pan = drawnPan(before, view);
  return revealed(after, {
    ...next,
    left: pan.left + now.x - was.x,
    top: pan.top + now.y - was.y,
  });
}

/** The focus, or its nearest ancestor still shown when collapsing hides it. */
function shownNode(mindmap: Mindmap, collapsed: ReadonlySet<string>, focus: Focus): Focus {
  if (focus === null) return null;
  const id = "box" in focus ? focus.box : `n${focus.edge.slice("edge:".length)}`;
  const k = Number(id.slice(1));
  let shown = k;
  for (let at = mindmap.nodes[k]?.parent ?? -1; at >= 0; at = mindmap.nodes[at]?.parent ?? -1) {
    if (collapsed.has(mindmap.nodes[at]?.id ?? "")) shown = at;
  }
  if (shown === k) return focus;
  const node = mindmap.nodes[shown];
  return node === undefined ? null : { box: node.id };
}

/** Collapses the focused node, or expands it, and keeps it where it was on screen. */
export function toggledNode(
  drawn: DrawnDiagram,
  view: DiagramViewState,
  id: string,
): DiagramViewState {
  const found = mindmapNode(drawn, id);
  if (found === undefined || found.node.children.length === 0) return view;
  const collapsed = new Set(view.collapsed);
  if (!collapsed.delete(id)) collapsed.add(id);
  return refolded(drawn, view, collapsed, { box: id });
}

/** Collapses every node with children but the root, so the root and its branches show. */
export function collapsedAll(drawn: DrawnDiagram, view: DiagramViewState): DiagramViewState {
  const { mindmap } = drawn.diagram;
  if (mindmap === undefined || !canCollapseAll(drawn, view)) return view;
  return refolded(drawn, view, new Set(branchIds(mindmap)), view.focus);
}

export function expandedAll(drawn: DrawnDiagram, view: DiagramViewState): DiagramViewState {
  if (!canExpandAll(drawn, view)) return view;
  return refolded(drawn, view, NOTHING_COLLAPSED, view.focus);
}

const middle = (r: Rect) => ({ x: r.x + r.w / 2, y: r.y + r.h / 2 });

/** The box nearest the middle of the window, which a zoom keeps in place when nothing is focused. */
function middleBox(scene: Scene, view: DiagramViewState, size: ViewSize): SceneBox | undefined {
  const { left, top } = drawnPan(scene, view);
  const x = left + size.width / 2;
  const y = top + size.height / 2;
  let nearest: SceneBox | undefined;
  let distance = Number.POSITIVE_INFINITY;
  for (const box of scene.boxes) {
    if (!box.selectable) continue;
    const m = middle(box);
    const d = Math.abs(m.x - x) + Math.abs(m.y - y);
    if (d < distance) {
      nearest = box;
      distance = d;
    }
  }
  return nearest;
}

/**
 * The view at another level, laid out again: the focus, or with nothing focused the box nearest
 * the middle of the window, keeps its middle where it was on screen; the pan is then clamped and
 * the focus brought into sight.
 */
function rezoomed(
  drawn: DrawnDiagram,
  view: DiagramViewState,
  level: Detail | null,
): DiagramViewState {
  const next: DiagramViewState = { ...view, level };
  const size = view.size;
  if (size === null) return next;
  const before = viewScene(drawn, view);
  const after = viewScene(drawn, next);
  if (after === before) return next;
  const box = middleBox(before, view, size);
  const anchor = shownFocus(before, view) ?? (box === undefined ? null : { box: box.id });
  const was = focusRect(before, anchor);
  const now = focusRect(after, anchor);
  const pan = drawnPan(before, view);
  if (was === null || now === null) return revealed(after, { ...next, ...pan });
  const from = middle(was);
  const to = middle(now);
  return revealed(after, { ...next, left: pan.left + to.x - from.x, top: pan.top + to.y - from.y });
}

/** The level one step more detailed for 1, less for -1; undefined at that end. */
function levelStep(drawn: DrawnDiagram, view: DiagramViewState, step: 1 | -1): Detail | undefined {
  const levels = zoomLevels(drawn);
  return levels[levels.indexOf(levelShown(drawn, view)) - step];
}

export function canZoom(drawn: DrawnDiagram, view: DiagramViewState, step: 1 | -1): boolean {
  return levelStep(drawn, view, step) !== undefined;
}

/** Zooms in for 1, out for -1; the same view at that end. */
export function zoomed(
  drawn: DrawnDiagram,
  view: DiagramViewState,
  step: 1 | -1,
): DiagramViewState {
  const level = levelStep(drawn, view, step);
  return level === undefined ? view : rezoomed(drawn, view, level);
}

/** Back to the level that fits; the same view when it already fits. */
export function fitted(drawn: DrawnDiagram, view: DiagramViewState): DiagramViewState {
  return view.level === null ? view : rezoomed(drawn, view, null);
}

/** The node whose hidden-count marker is under a cell of the canvas. */
export function markerUnder(
  scene: Scene,
  view: DiagramViewState,
  x: number,
  y: number,
): string | null {
  if (offOrCue(scene, view, x, y)) return null;
  const { left, top } = drawnPan(scene, view);
  const sx = x + left;
  const sy = y + top;
  for (const text of scene.texts) {
    if (text.box === undefined || text.y !== sy) continue;
    if (sx >= text.x && sx < text.x + textWidth(text.text)) return text.box;
  }
  return null;
}
