import type { Icons } from "../icons.ts";
import {
  CELL_BOLD,
  type CellPicture,
  HEAVY_LINES,
  LIGHT_LINES,
  LINE_E,
  LINE_N,
  LINE_S,
  LINE_W,
  PictureDraft,
  plainLine,
  textCells,
} from "../picture.ts";
import { type ColourToken, DIAGRAM_TONE_TOKENS } from "../themes/tokens.ts";
import {
  type Cell,
  EdgeLight,
  type Highlight,
  highlightOf,
  isLit,
  type Rect,
  type Scene,
  type SceneBox,
  type SceneEdge,
  sceneBounds,
  TABLE_GAP,
  type Tone,
} from "./scene.ts";

/** A rectangle of the picture, in scene columns and rows. */
export interface DiagramWindow {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

/**
 * Where scene row `y` is drawn, or -1: the scene's first `stickyTop` rows stay at the top, and the
 * rows below them pan by `top`, under them.
 */
function rowMap(scene: Scene, top: number): (y: number) => number {
  const sticky = scene.stickyTop;
  if (top === 0) return (y) => y;
  return (y) => {
    if (y < sticky) return y;
    const row = y - top;
    return row >= sticky ? row : -1;
  };
}

/** The routed edges drawn in a window of the scene, a cell of the window each. */
export interface EdgeGrid extends DiagramWindow {
  /** Direction bits: `LINE_N` and its kin. */
  readonly mask: Uint8Array;
  /** The `EdgeLight` of the edge that styles the cell, or 0 for no edge. */
  readonly light: Uint8Array;
  /** The direction an arrowhead points, as a direction bit, or 0. */
  readonly arrow: Uint8Array;
  readonly dashed: Uint8Array;
  readonly heavy: Uint8Array;
  readonly tone: readonly (Tone | undefined)[];
  /** The highest layer drawn in the cell, or -1. */
  readonly layer: Int8Array;
}

const towards = (dx: number, dy: number): number =>
  dx > 0 ? LINE_E : dx < 0 ? LINE_W : dy > 0 ? LINE_S : LINE_N;
const opposite = (bit: number): number =>
  bit === LINE_N ? LINE_S : bit === LINE_S ? LINE_N : bit === LINE_E ? LINE_W : LINE_E;

/**
 * The edges over a window of the scene, lit by the highlight. A higher layer replaces what is under
 * it except where it starts, so a message leaving a lifeline joins it; in one layer a lit edge is
 * drawn alone, so a trace has no stubs of faded edges under it. Only the window's cells are stored.
 */
export function edgeGrid(scene: Scene, highlight: Highlight, window: DiagramWindow): EdgeGrid {
  const { left, top } = window;
  const width = Math.max(0, window.width);
  const height = Math.max(0, window.height);
  const size = width * height;
  const mask = new Uint8Array(size);
  const light = new Uint8Array(size);
  const arrow = new Uint8Array(size);
  const dashed = new Uint8Array(size);
  const heavy = new Uint8Array(size);
  const tone = new Array<Tone | undefined>(size);
  const layer = new Int8Array(size).fill(-1);
  const grid = { left, top, width, height, mask, light, arrow, dashed, heavy, tone, layer };
  if (size === 0) return grid;
  const rowOf = rowMap(scene, top);
  const lightOf = (edge: SceneEdge): number => highlight.edgeLight.get(edge.id) ?? EdgeLight.plain;
  const ordered = [...scene.edges].sort((a, b) => a.layer - b.layer || lightOf(a) - lightOf(b));
  for (const edge of ordered) {
    const s = lightOf(edge);
    const { cells } = edge;
    for (let k = 0; k < cells.length; k++) {
      const [x, y] = cells[k] as readonly [number, number];
      const vx = x - left;
      const vy = rowOf(y);
      if (vx < 0 || vx >= width || vy < 0 || vy >= height) continue;
      let bits = 0;
      const before = cells[k - 1];
      const after = cells[k + 1];
      if (before !== undefined) bits |= opposite(towards(x - before[0], y - before[1]));
      if (after !== undefined) bits |= towards(after[0] - x, after[1] - y);
      const i = vy * width + vx;
      const current = light[i] as number;
      const below = (layer[i] as number) < edge.layer;
      const replace = current === 0 || (below ? k !== 0 : isLit(s) && !isLit(current));
      if (replace) {
        mask[i] = bits;
        arrow[i] = 0;
      } else if (below || isLit(s) || !isLit(current)) {
        mask[i] = (mask[i] as number) | bits;
      } else continue;
      if (replace || s >= current) {
        light[i] = s;
        dashed[i] = edge.dashed ? 1 : 0;
        heavy[i] = edge.heavy === true ? 1 : 0;
        tone[i] = edge.tone;
      }
      layer[i] = Math.max(layer[i] as number, edge.layer);
      if (k === cells.length - 1 && edge.arrowEnd && before !== undefined && light[i] === s) {
        arrow[i] = towards(x - before[0], y - before[1]);
      }
    }
  }
  return grid;
}

const ARROWS: { readonly [bit: number]: string } = {
  [LINE_N]: "▲",
  [LINE_E]: "▶",
  [LINE_S]: "▼",
  [LINE_W]: "◀",
};

function lineGlyph(mask: number, heavy: boolean, dashed: boolean): string {
  if (dashed && (mask & (LINE_E | LINE_W)) === 0) return heavy ? "┇" : "┆";
  if (dashed && (mask & (LINE_N | LINE_S)) === 0) return heavy ? "┅" : "┄";
  return (heavy ? HEAVY_LINES : LIGHT_LINES)[mask & 15] ?? " ";
}

/** The colour of an edge by how it is lit; a plain edge with no tone of its own is muted. */
function edgeToken(light: number, tone: Tone | undefined): ColourToken {
  switch (light) {
    case EdgeLight.focused:
      return "focus";
    case EdgeLight.out:
      return "accent";
    case EdgeLight.into:
      return "warning";
    case EdgeLight.faded:
      return "diagramFaded";
    default:
      return tone === undefined ? "mutedText" : DIAGRAM_TONE_TOKENS[tone];
  }
}

interface Border {
  readonly tl: string;
  readonly tr: string;
  readonly bl: string;
  readonly br: string;
  readonly h: string;
  /** The left and right sides. */
  readonly l: string;
  readonly r: string;
}

const RECT: Border = { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "─", l: "│", r: "│" };
const ROUND: Border = { tl: "╭", tr: "╮", bl: "╰", br: "╯", h: "─", l: "│", r: "│" };
const HEAVY: Border = { tl: "┏", tr: "┓", bl: "┗", br: "┛", h: "━", l: "┃", r: "┃" };
const DOUBLE: Border = { tl: "╔", tr: "╗", bl: "╚", br: "╝", h: "═", l: "║", r: "║" };
const CLOUD: Border = { ...ROUND, h: "┄", l: "┆", r: "┆" };
const BORDERS: { readonly [K in SceneBox["shape"]]: Border } = {
  rect: RECT,
  note: RECT,
  round: ROUND,
  person: ROUND,
  cylinder: ROUND,
  stadium: { ...ROUND, l: "(", r: ")" },
  diamond: { tl: "╱", tr: "╲", bl: "╲", br: "╱", h: "─", l: "<", r: ">" },
  frame: { tl: "┌", tr: "┐", bl: "└", br: "┘", h: "┄", l: "┆", r: "┆" },
  bang: DOUBLE,
  cloud: CLOUD,
  start: RECT,
  end: RECT,
};
/** A focused box keeps its shape's sides, heavy where there is a heavy glyph. */
const FOCUSED: { readonly [K in SceneBox["shape"]]: Border } = {
  ...BORDERS,
  rect: HEAVY,
  note: HEAVY,
  round: HEAVY,
  person: HEAVY,
  cylinder: HEAVY,
  stadium: { ...HEAVY, l: "(", r: ")" },
  diamond: { ...BORDERS.diamond, h: "━" },
  // No heavy double glyphs: a focused bang stays double, in the focus colour.
  bang: DOUBLE,
  cloud: { ...HEAVY, h: "┅", l: "┇", r: "┇" },
};

/** A shape whose border has a colour of its own while it is bright and not focused. */
const SHAPE_STROKE: { readonly [K in SceneBox["shape"]]?: ColourToken } = { bang: "warning" };

/** Shapes whose left and right sides are lines an edge can leave by. */
const LINE_SIDES: ReadonlySet<SceneBox["shape"]> = new Set([
  "rect",
  "note",
  "round",
  "person",
  "cylinder",
  "bang",
  "cloud",
]);

const HEAVY_PORTS: { readonly [glyph: string]: string } = {
  "┬": "┳",
  "┴": "┻",
  "├": "┣",
  "┤": "┫",
  "┼": "╋",
};

/** Where a single line meets a double border. */
const DOUBLE_PORTS: { readonly [glyph: string]: string } = {
  "┬": "╤",
  "┴": "╧",
  "├": "╟",
  "┤": "╢",
};

interface BoxLook {
  readonly isFocus: boolean;
  /** Bright: nothing is focused, or the box is the focus or next to it. */
  readonly on: boolean;
  readonly stroke: ColourToken;
  readonly fill: ColourToken;
}

export interface DiagramPictureOptions {
  readonly scene: Scene;
  /** What is focused and lit; nothing when left out. */
  readonly highlight?: Highlight;
  readonly width: number;
  readonly height: number;
  /** The scene cell drawn in the picture's top-left corner; the sticky rows stay above `top`. */
  readonly left?: number;
  readonly top?: number;
  /** When given, draws overflow cues on any edge where the diagram continues past the window. */
  readonly icons?: Icons;
  /** Precomputed `sceneBounds(scene)`, to avoid scanning the scene when drawing overflow cues. */
  readonly bounds?: Rect;
}

/** Which edges of a window hold overflow cues, or -1 where the diagram does not continue. */
export interface DiagramCues {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/**
 * Where overflow cues lie in a window of the scene: on any side where `bounds` extends past the
 * window. Narrow or short windows drop the near cue first so the far one keeps a cell of its own.
 */
export function diagramCues(scene: Scene, bounds: Rect, window: DiagramWindow): DiagramCues {
  const { left, top, width, height } = window;
  if (width <= 0 || height <= 0 || bounds.w <= 0 || bounds.h <= 0) {
    return { left: -1, right: -1, top: -1, bottom: -1 };
  }
  const contentBottom = Math.min(height, Math.max(scene.stickyTop, bounds.y + bounds.h - top));
  const contentRight = Math.min(width, Math.max(0, bounds.x + bounds.w - left));
  const moreLeft = left > bounds.x;
  const moreRight = left + width < bounds.x + bounds.w;
  const moreUp = top > bounds.y;
  const moreDown = top + height < bounds.y + bounds.h;
  const right = moreRight && contentBottom > 0 ? width - 1 : -1;
  const leftCol = moreLeft && (right < 0 || width >= 2) && contentBottom > 0 ? 0 : -1;
  const scrollTop = scene.stickyTop;
  const bottom = moreDown && height > scrollTop && contentRight > 0 ? height - 1 : -1;
  const topRow =
    moreUp && height > scrollTop && (bottom < 0 || height - scrollTop >= 2) && contentRight > 0
      ? scrollTop
      : -1;
  return { left: leftCol, right, top: topRow, bottom };
}

/**
 * The visible part of a diagram as cells. Frames are drawn under everything, then the edges, the
 * frame and edge labels, the cardinality marks over their edges' cells, the boxes and the free
 * texts. While something is focused, what is not near it fades. Panned down, a divider is drawn on the first row under the sticky rows. Every label
 * is stripped of escape sequences and control characters here.
 */
export function diagramPicture(options: DiagramPictureOptions): CellPicture {
  const { scene, width, height } = options;
  const left = options.left ?? 0;
  const top = options.top ?? 0;
  const highlight = options.highlight ?? highlightOf(scene, null);
  const draft = new PictureDraft(width, height);
  if (draft.width === 0 || draft.height === 0) return draft.finish();
  const rowOf = rowMap(scene, top);
  const focused = highlight.focus !== null;
  const focusBox =
    highlight.focus !== null && "box" in highlight.focus ? highlight.focus.box : null;

  const put = (
    x: number,
    y: number,
    char: string,
    fg: ColourToken,
    bg: ColourToken,
    attributes = 0,
  ) => draft.put(x - left, rowOf(y), char, fg, bg, attributes);
  /** Writes stored text, measured once it is clean: within `max` cells, or as wide as it is. */
  const write = (
    text: string,
    x: number,
    y: number,
    fg: ColourToken,
    bg: ColourToken,
    attributes = 0,
    max = Number.POSITIVE_INFINITY,
  ) => {
    const row = rowOf(y);
    if (row < 0 || row >= draft.height || x - left >= draft.width) return;
    draft.write(plainLine(text), x - left, row, max, fg, bg, attributes);
  };
  const shown = (x: number, y: number, w: number, h: number): boolean => {
    if (x + w <= left || x >= left + draft.width || h <= 0) return false;
    if (y < scene.stickyTop && y < draft.height) return true;
    const first = Math.max(y - top, scene.stickyTop);
    const last = y + h - 1 - top;
    return first <= last && first < draft.height;
  };

  const frames: SceneBox[] = [];
  const nodes: SceneBox[] = [];
  for (const box of scene.boxes) {
    if (!shown(box.x, box.y, box.w, box.h)) continue;
    (box.shape === "frame" ? frames : nodes).push(box);
  }
  const frameToken = (box: SceneBox): ColourToken =>
    focused ? "diagramFaded" : DIAGRAM_TONE_TOKENS[box.tone];

  for (const box of frames) border(box, BORDERS.frame, frameToken(box), "background");

  const edges = edgeGrid(scene, highlight, {
    left,
    top,
    width: draft.width,
    height: draft.height,
  });
  for (let vy = 0; vy < edges.height; vy++) {
    for (let vx = 0; vx < edges.width; vx++) {
      const i = vy * edges.width + vx;
      const bits = edges.mask[i] as number;
      const arrow = edges.arrow[i] as number;
      if (bits === 0 && arrow === 0) continue;
      const light = edges.light[i] as number;
      const glyph =
        arrow !== 0
          ? (ARROWS[arrow] ?? " ")
          : lineGlyph(bits, edges.heavy[i] === 1 || isLit(light), edges.dashed[i] === 1);
      draft.put(vx, vy, glyph, edgeToken(light, edges.tone[i]), "background");
    }
  }

  for (const box of frames) {
    const label = box.lines.map((line) => line.text).join(" ");
    const bold = focused ? 0 : CELL_BOLD;
    write(` ${label} `, box.x + 2, box.y, frameToken(box), "background", bold, box.w - 4);
  }

  for (const edge of scene.edges) {
    const { label } = edge;
    if (label === undefined) continue;
    const light = highlight.edgeLight.get(edge.id) ?? EdgeLight.plain;
    const lit = isLit(light);
    const fg = lit ? edgeToken(light, edge.tone) : focused ? "diagramFaded" : "text";
    write(label.text, label.x, label.y, fg, "background", lit ? CELL_BOLD : 0);
  }

  for (const edge of scene.edges) {
    if (edge.marks === undefined) continue;
    const light = highlight.edgeLight.get(edge.id) ?? EdgeLight.plain;
    const lit = isLit(light);
    const fg = lit ? edgeToken(light, edge.tone) : focused ? "diagramFaded" : "text";
    for (const mark of edge.marks) {
      write(mark.text, mark.x, mark.y, fg, "background", lit ? CELL_BOLD : 0);
    }
  }

  const byId = new Map<string, SceneBox>();
  for (const box of nodes) {
    byId.set(box.id, box);
    drawBox(box);
  }
  for (const edge of scene.edges) {
    if (edge.from === null || !edge.selectable) continue;
    const box = byId.get(edge.from);
    if (box !== undefined) port(box, edge.cells[0]);
    // A marked edge has no arrowhead: it joins the box at its end too.
    const joins = edge.marks !== undefined || edge.joinsEnd === true;
    const target = edge.to === null || !joins ? undefined : byId.get(edge.to);
    if (target !== undefined) port(target, edge.cells[edge.cells.length - 1]);
  }

  for (const text of scene.texts) {
    const on = !focused || (text.box !== undefined && highlight.bright.has(text.box));
    const fg = on ? DIAGRAM_TONE_TOKENS[text.tone] : "diagramFaded";
    const bold = text.bold === true && on ? CELL_BOLD : 0;
    write(text.text, text.x, text.y, fg, "background", bold);
  }

  if (top > 0 && scene.stickyTop > 0 && scene.stickyTop < draft.height) {
    for (let vx = 0; vx < draft.width; vx++) {
      draft.put(vx, scene.stickyTop, "─", "border", "background");
    }
  }

  if (options.icons !== undefined) {
    drawCues(options.icons, options.bounds ?? sceneBounds(scene));
  }

  return draft.finish();

  function drawCues(icons: Icons, bounds: Rect): void {
    const cues = diagramCues(scene, bounds, {
      left,
      top,
      width: draft.width,
      height: draft.height,
    });
    const contentTop = scene.stickyTop > 0 ? 0 : Math.max(0, bounds.y - top);
    const contentBottom = Math.min(
      draft.height,
      Math.max(scene.stickyTop, bounds.y + bounds.h - top),
    );
    const contentLeft = Math.max(0, bounds.x - left);
    const contentRight = Math.min(draft.width, Math.max(0, bounds.x + bounds.w - left));
    const y0 = cues.top >= 0 ? cues.top + 1 : contentTop;
    const y1 = cues.bottom >= 0 ? cues.bottom - 1 : contentBottom - 1;
    const midRow =
      y0 <= y1 ? Math.floor((y0 + y1) / 2) : cues.top > 0 ? Math.floor((cues.top - 1) / 2) : -1;
    const drawSide = (col: number, glyph: string) => {
      for (let sy = contentTop; sy < contentBottom; sy++) {
        draft.put(col, sy, " ", "text", "background");
      }
      if (midRow >= contentTop && midRow < contentBottom) {
        draft.put(col, midRow, glyph, "accent", "background", CELL_BOLD);
      }
    };
    if (cues.left >= 0) drawSide(cues.left, icons.moreLeft);
    if (cues.right >= 0) drawSide(cues.right, icons.moreRight);

    const x0 = cues.left >= 0 ? cues.left + 1 : contentLeft;
    const x1 = cues.right >= 0 ? cues.right - 1 : contentRight - 1;
    const midCol = x0 <= x1 ? Math.floor((x0 + x1) / 2) : -1;
    const drawHorizontal = (row: number, glyph: string) => {
      if (scene.stickyTop > 0 && top > 0 && row === scene.stickyTop) {
        if (midCol < 0) return;
        if (midCol - 1 >= x0) draft.put(midCol - 1, row, " ", "text", "background");
        draft.put(midCol, row, glyph, "accent", "background", CELL_BOLD);
        if (midCol + 1 <= x1) draft.put(midCol + 1, row, " ", "text", "background");
        return;
      }
      for (let sx = x0; sx <= x1; sx++) draft.put(sx, row, " ", "text", "background");
      if (midCol >= 0) draft.put(midCol, row, glyph, "accent", "background", CELL_BOLD);
    };
    if (cues.top >= 0) drawHorizontal(cues.top, icons.moreUp);
    if (cues.bottom >= 0) drawHorizontal(cues.bottom, icons.moreDown);
  }

  function border(box: SceneBox, b: Border, fg: ColourToken, bg: ColourToken): void {
    const { x, y, w, h } = box;
    for (let col = 1; col < w - 1; col++) {
      put(x + col, y, b.h, fg, bg);
      put(x + col, y + h - 1, b.h, fg, bg);
    }
    for (let row = 1; row < h - 1; row++) {
      put(x, y + row, b.l, fg, bg);
      put(x + w - 1, y + row, b.r, fg, bg);
    }
    put(x, y, b.tl, fg, bg);
    put(x + w - 1, y, b.tr, fg, bg);
    put(x, y + h - 1, b.bl, fg, bg);
    put(x + w - 1, y + h - 1, b.br, fg, bg);
  }

  function look(box: SceneBox): BoxLook {
    const isFocus = box.id === focusBox;
    const on = !focused || highlight.bright.has(box.id);
    const own = SHAPE_STROKE[box.shape] ?? DIAGRAM_TONE_TOKENS[box.tone];
    const stroke = isFocus ? "focus" : on ? own : "diagramFaded";
    return { isFocus, on, stroke, fill: isFocus ? "selection" : "surface" };
  }

  function drawBox(box: SceneBox): void {
    const { x, y, w, h } = box;
    const { isFocus, on, stroke, fill } = look(box);
    if (box.shape === "start" || box.shape === "end") {
      put(
        x + Math.floor(w / 2),
        y,
        box.shape === "start" ? "●" : "◉",
        stroke,
        "background",
        CELL_BOLD,
      );
      return;
    }
    for (let row = 0; row < h; row++) {
      for (let col = 0; col < w; col++) put(x + col, y + row, " ", "text", fill);
    }
    border(box, (isFocus ? FOCUSED : BORDERS)[box.shape], stroke, fill);
    if (box.shape === "cylinder" && h > 2) {
      for (let col = 1; col < w - 1; col++) put(x + col, y + 1, isFocus ? "━" : "─", stroke, fill);
      put(x, y + 1, isFocus ? "┣" : "├", stroke, fill);
      put(x + w - 1, y + 1, isFocus ? "┫" : "┤", stroke, fill);
    }
    if (box.shape === "person") put(x + Math.floor(w / 2), y, "●", stroke, fill);

    const first = box.shape === "cylinder" ? 2 : 1;
    const inner = w - 4;
    if (box.table !== undefined) table(box, first + box.lines.length, isFocus, on, stroke, fill);
    box.lines.forEach((line, k) => {
      const ty = y + first + k;
      if (ty >= y + h - 1) return;
      const row = rowOf(ty);
      if (row < 0 || row >= draft.height) return;
      const cells = textCells(plainLine(line.text), inner);
      const cx = x + 2 + Math.max(0, Math.floor((inner - cells.length) / 2));
      const style = line.style ?? "title";
      const fg: ColourToken = !on ? "diagramFaded" : style === "meta" ? "mutedText" : "text";
      const bold = on && style === "title" ? CELL_BOLD : 0;
      draft.cells(cells, cx - left, row, fg, fill, bold);
    });
  }

  /** A divider across the box at row `at`, then the table's rows under it, in columns. */
  function table(
    box: SceneBox,
    at: number,
    isFocus: boolean,
    on: boolean,
    stroke: ColourToken,
    fill: ColourToken,
  ): void {
    const { x, y, w, h } = box;
    const columns = box.table?.columns ?? [];
    const dividerY = y + at;
    if (dividerY >= y + h - 1) return;
    for (let col = 1; col < w - 1; col++) put(x + col, dividerY, isFocus ? "━" : "─", stroke, fill);
    put(x, dividerY, isFocus ? "┣" : "├", stroke, fill);
    put(x + w - 1, dividerY, isFocus ? "┫" : "┤", stroke, fill);
    box.table?.rows.forEach((cells, k) => {
      const ty = dividerY + 1 + k;
      if (ty >= y + h - 1) return;
      const row = rowOf(ty);
      if (row < 0 || row >= draft.height) return;
      let cx = x + 2;
      columns.forEach((column, c) => {
        if (column.width === 0) return;
        const text = cells[c] ?? "";
        const fg: ColourToken = !on
          ? "diagramFaded"
          : column.style === "meta"
            ? "mutedText"
            : "text";
        draft.cells(textCells(plainLine(text), column.width), cx - left, row, fg, fill, 0);
        cx += column.width + TABLE_GAP;
      });
    });
  }

  /** A junction on the border where an edge meets the box, so the line visibly starts there. */
  function port(box: SceneBox, start: Cell | undefined): void {
    if (start === undefined || box.sticky === true) return;
    if (box.shape === "start" || box.shape === "end") return;
    const [x, y] = start;
    const across = x > box.x && x < box.x + box.w - 1;
    const along = y > box.y && y < box.y + box.h - 1 && LINE_SIDES.has(box.shape);
    let glyph: string;
    let bx = x;
    let by = y;
    if (across && y === box.y + box.h) [glyph, by] = ["┬", y - 1];
    else if (across && y === box.y - 1) [glyph, by] = ["┴", y + 1];
    else if (along && x === box.x + box.w) [glyph, bx] = ["├", x - 1];
    else if (along && x === box.x - 1) [glyph, bx] = ["┤", x + 1];
    else return;
    // A person's head and a cylinder's lid line are kept: the edge joins them.
    if (box.shape === "person" && by === box.y && bx === box.x + Math.floor(box.w / 2)) return;
    if (box.shape === "cylinder" && by === box.y + 1) glyph = "┼";
    if (box.shape === "bang") glyph = DOUBLE_PORTS[glyph] ?? glyph;
    // A line meeting a side on a table's divider row joins the divider.
    const divider = box.y + (box.shape === "cylinder" ? 2 : 1) + box.lines.length;
    const onSide = bx !== x;
    if (box.table !== undefined && onSide && by === divider && by < box.y + box.h - 1) glyph = "┼";
    const { isFocus, stroke, fill } = look(box);
    put(bx, by, isFocus ? (HEAVY_PORTS[glyph] ?? glyph) : glyph, stroke, fill);
  }
}
