import { type Icons, READINESS_ICONS } from "../icons.ts";
import { sanitize } from "../sanitize.ts";
import { type ColourToken, PLAN_CARD_TOKENS, STATUS_TOKENS } from "../themes/tokens.ts";
import { type CellGeometry, cardLabel } from "./geometry.ts";
import type { PlanGraph } from "./layout.ts";
import { EdgeStyle, edgeCells, edgeGlyph, type PlanRoutes } from "./routing.ts";
import type { PlanTrace } from "./trace.ts";

/** A cell's attributes, as bits. */
export const CELL_BOLD = 1;

/**
 * A plan drawn in terminal cells, row by row, with theme tokens for colours: what a canvas copies into
 * its buffer and the reader draws as run lines.
 */
export interface CellPicture {
  readonly width: number;
  readonly height: number;
  /** Each cell's grapheme, or "" for the cell a wide grapheme on its left covers. */
  readonly chars: readonly string[];
  readonly fg: readonly ColourToken[];
  readonly bg: readonly ColourToken[];
  readonly attributes: Uint8Array;
}

export interface PictureCell {
  readonly char: string;
  readonly fg: ColourToken;
  readonly bg: ColourToken;
  readonly attributes: number;
}

export function pictureCell(picture: CellPicture, x: number, y: number): PictureCell {
  const i = y * picture.width + x;
  return {
    char: picture.chars[i] ?? " ",
    fg: picture.fg[i] ?? "text",
    bg: picture.bg[i] ?? "background",
    attributes: picture.attributes[i] ?? 0,
  };
}

/** The picture's characters, a line a row. */
export function pictureText(picture: CellPicture): string {
  const rows: string[] = [];
  for (let y = 0; y < picture.height; y++) {
    rows.push(picture.chars.slice(y * picture.width, (y + 1) * picture.width).join(""));
  }
  return rows.join("\n");
}

export interface PictureOptions {
  readonly graph: PlanGraph;
  /** The geometry at the density drawn. */
  readonly geometry: CellGeometry;
  /** The edges routed on `geometry`. */
  readonly routes: PlanRoutes;
  readonly trace: PlanTrace | null;
  readonly selected: number | null;
  readonly icons: Icons;
  readonly width: number;
  readonly height: number;
  /** The plan cell drawn in the picture's top-left corner, right of the lane names. */
  readonly left?: number;
  readonly top?: number;
}

const EDGE_TOKENS: { readonly [K in EdgeStyle]: ColourToken } = {
  [EdgeStyle.none]: "background",
  [EdgeStyle.fadedDone]: "planFaded",
  [EdgeStyle.faded]: "planFaded",
  [EdgeStyle.done]: "statusComplete",
  [EdgeStyle.open]: "mutedText",
  [EdgeStyle.needs]: "planNeeds",
  [EdgeStyle.unblocks]: "planUnblocks",
};

const ELLIPSIS = "…";
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Stored text as one line with no escape sequence. */
function oneLine(text: string): string {
  return sanitize(text).replace(/[\n\t]/g, " ");
}

/**
 * The text as cells, at most `max` of them and cut with `…` when it is wider: each a grapheme, and ""
 * after a wide one for the cell it covers. A grapheme that takes no cell is dropped.
 */
function textCells(text: string, max: number): string[] {
  if (max <= 0) return [];
  if (PRINTABLE_ASCII.test(text)) {
    return text.length <= max ? [...text] : [...text.slice(0, max - 1), ELLIPSIS];
  }
  const cells: string[] = [];
  let cut = -1;
  for (const { segment } of graphemes.segment(text)) {
    const width = Math.min(2, Bun.stringWidth(segment));
    if (width === 0) continue;
    if (cut < 0 && cells.length + width > max - 1) cut = cells.length;
    cells.push(segment);
    if (width === 2) cells.push("");
    if (cells.length > max) break;
  }
  return cells.length <= max ? cells : [...cells.slice(0, cut), ELLIPSIS];
}

/**
 * The visible part of the plan as cells. The lane names do not scroll: they are drawn last, over
 * the cards and edges that pass under them, with overflow cues where the graph continues sideways.
 */
export function planPicture(options: PictureOptions): CellPicture {
  const { graph, geometry, routes, trace, selected, icons, width: viewW, height: viewH } = options;
  const ox = options.left ?? 0;
  const oy = options.top ?? 0;
  const { width, height, nodeW, nodeH, labelW, laneTop, laneHeight, rowLane, density } = geometry;
  const size = Math.max(0, viewW * viewH);
  const chars: string[] = new Array<string>(size).fill(" ");
  const fg: ColourToken[] = new Array<ColourToken>(size).fill("text");
  const bg: ColourToken[] = new Array<ColourToken>(size).fill("background");
  const attributes = new Uint8Array(size);
  // The cells that start a wide grapheme, so a later write over half of one can be mended.
  const wide = new Uint8Array(size);

  const laneBg = (lane: number): ColourToken =>
    lane < 0 || lane % 2 === 0 ? "background" : "surface";

  const fill = (x: number, y: number, w: number, h: number, colour: ColourToken) => {
    const x1 = Math.max(0, x);
    const x2 = Math.min(viewW, x + w);
    for (let row = Math.max(0, y); row < Math.min(viewH, y + h); row++) {
      for (let i = row * viewW + x1; i < row * viewW + x2; i++) {
        chars[i] = " ";
        fg[i] = "text";
        bg[i] = colour;
        attributes[i] = 0;
        wide[i] = 0;
      }
    }
  };

  const put = (
    x: number,
    y: number,
    char: string,
    colour: ColourToken,
    on: ColourToken,
    attribute = 0,
    isWide = false,
  ) => {
    if (x < 0 || y < 0 || x >= viewW || y >= viewH) return;
    const i = y * viewW + x;
    chars[i] = char;
    fg[i] = colour;
    bg[i] = on;
    attributes[i] = attribute;
    wide[i] = isWide ? 1 : 0;
  };

  const write = (
    text: string,
    x: number,
    y: number,
    max: number,
    colour: ColourToken,
    on: ColourToken,
    attribute = 0,
  ) => {
    const cells = textCells(text, max);
    for (let k = 0; k < cells.length; k++) {
      put(x + k, y, cells[k] as string, colour, on, attribute, cells[k + 1] === "");
    }
  };

  graph.laneLabels.forEach((_, lane) => {
    fill(0, (laneTop[lane] ?? 0) - oy, viewW, laneHeight[lane] ?? 0, laneBg(lane));
  });

  // The lane names cover the columns left of `labelW`, so no edge is drawn there.
  const edgeW = Math.max(0, viewW - labelW);
  const edges = edgeCells(routes, trace, {
    left: ox + labelW,
    top: oy,
    width: edgeW,
    height: viewH,
  });
  for (let sy = 0; sy < viewH; sy++) {
    const on = laneBg(rowLane[sy + oy] ?? -1);
    for (let sx = labelW; sx < viewW; sx++) {
      const i = sy * edgeW + sx - labelW;
      const bits = edges.mask[i] ?? 0;
      if (bits === 0) continue;
      const style = (edges.style[i] ?? EdgeStyle.none) as EdgeStyle;
      put(sx, sy, edgeGlyph(bits, style), EDGE_TOKENS[style], on);
    }
  }

  const needs = new Set(trace?.needs);
  const unblocks = new Set(trace?.unblocks);
  for (const node of graph.layout.nodes) {
    const p = geometry.positions.get(node.ticket);
    const ticket = graph.tickets.get(node.ticket);
    if (p === undefined || ticket === undefined) continue;
    const x = p.x - ox;
    const y = p.y - oy;
    if (x + nodeW <= labelW || x >= viewW || y + nodeH <= 0 || y >= viewH) continue;

    const id = node.ticket;
    const side: ColourToken | null = needs.has(id)
      ? "planNeeds"
      : unblocks.has(id)
        ? "planUnblocks"
        : null;
    const lit = trace === null || trace.origin === id || side !== null;
    const isSelected = selected === id;
    const dim = !isSelected && (node.outside || !lit);
    const category = STATUS_TOKENS[ticket.category];
    const card: ColourToken = isSelected
      ? "planCardSelected"
      : node.outside
        ? "planCardOutside"
        : lit
          ? PLAN_CARD_TOKENS[ticket.category]
          : "planCardFaded";
    const bar = isSelected ? "focus" : (side ?? (dim ? "planFaded" : category));
    const mark = dim ? "planFaded" : category;
    const title = dim ? "planFaded" : "text";
    const bold = dim ? 0 : CELL_BOLD;
    const markChar = icons[READINESS_ICONS[node.readiness]];
    const label = cardLabel(id);

    fill(x, y, nodeW, nodeH, card);
    for (let row = 0; row < nodeH; row++) put(x, y + row, node.outside ? "╎" : "▌", bar, card);
    if (isSelected) {
      const rightChar = node.outside ? "╎" : "▐";
      for (let row = 0; row < nodeH; row++) put(x + nodeW - 1, y + row, rightChar, "focus", card);
      const topRow = y - 1;
      const bottomRow = y + nodeH;
      const x1 = Math.max(labelW, x);
      const x2 = Math.min(viewW, x + nodeW);
      if (topRow >= 0 && topRow < viewH) {
        const on = laneBg(rowLane[topRow + oy] ?? -1);
        for (let col = x1; col < x2; col++) {
          if (chars[topRow * viewW + col] === " ") put(col, topRow, "▁", "focus", on);
        }
      }
      if (bottomRow >= 0 && bottomRow < viewH) {
        const on = laneBg(rowLane[bottomRow + oy] ?? -1);
        for (let col = x1; col < x2; col++) {
          if (chars[bottomRow * viewW + col] === " ") put(col, bottomRow, "▔", "focus", on);
        }
      }
    }
    if (density === "mini") {
      write(label, x + 1, y, nodeW - 1, title, card, bold);
    } else if (density === "compact") {
      put(x + 2, y, markChar, mark, card);
      write(`${label} ${oneLine(ticket.title)}`, x + 4, y, nodeW - 5, title, card, bold);
    } else {
      write(oneLine(ticket.title), x + 2, y, nodeW - 3, title, card, bold);
      const meta = [
        label,
        ticket.assignee === null ? "" : `@${oneLine(ticket.assignee)}`,
        node.outside ? "outside" : node.readiness,
      ]
        .filter((part) => part !== "")
        .join(" · ");
      put(x + 2, y + 1, markChar, mark, card);
      write(meta, x + 4, y + 1, nodeW - 5, dim ? "planFaded" : "mutedText", card);
    }
  }

  const laneAnchorRows: number[] = [];
  if (labelW > 0) {
    const firstRow = laneTop.map((top) => top);
    const seen = new Set<number>();
    for (const node of graph.layout.nodes) {
      if (seen.has(node.lane)) continue;
      seen.add(node.lane);
      const p = geometry.positions.get(node.ticket);
      if (p !== undefined) firstRow[node.lane] = p.y;
    }
    graph.laneLabels.forEach((name, lane) => {
      const laneStart = laneTop[lane] ?? 0;
      const rowsTop = Math.max(0, laneStart - oy);
      const rowsBottom = Math.min(viewH, laneStart + (laneHeight[lane] ?? 0) - oy);
      if (rowsBottom <= rowsTop) return;
      fill(0, rowsTop, labelW, rowsBottom - rowsTop, laneBg(lane));
      // The name sits on the lane's first card row while that row is on screen, then sticks to the top.
      const row = Math.min(rowsBottom - 1, Math.max(rowsTop, (firstRow[lane] ?? laneStart) - oy));
      laneAnchorRows.push(row);
      write(oneLine(name), 1, row, labelW - 2, "text", laneBg(lane), CELL_BOLD);
    });
  }

  const contentBottom = Math.min(viewH, Math.max(0, height - oy));
  const moreLeft = ox > 0;
  const moreRight = ox + viewW < width;
  if (graph.layout.nodes.length > 0 && contentBottom > 0 && viewW > labelW) {
    const cueRows = labelW > 0 ? laneAnchorRows : [Math.floor((contentBottom - 1) / 2)];
    const drawCue = (col: number, glyph: string) => {
      for (let sy = 0; sy < contentBottom; sy++) {
        put(col, sy, " ", "text", laneBg(rowLane[sy + oy] ?? -1));
      }
      for (const row of cueRows) {
        if (row < 0 || row >= contentBottom) continue;
        put(col, row, glyph, "accent", laneBg(rowLane[row + oy] ?? -1), CELL_BOLD);
      }
    };
    if (moreLeft && (!moreRight || viewW >= labelW + 2)) drawCue(labelW, icons.moreLeft);
    if (moreRight) drawCue(viewW - 1, icons.moreRight);
  }

  // Half a wide grapheme, cut by the picture's edge or drawn over, is a blank.
  for (let i = 0; i < size; i++) {
    const x = i % viewW;
    if (chars[i] === "" && (x === 0 || wide[i - 1] === 0)) chars[i] = " ";
    else if (wide[i] === 1 && (x === viewW - 1 || chars[i + 1] !== "")) chars[i] = " ";
  }

  return { width: viewW, height: viewH, chars, fg, bg, attributes };
}
