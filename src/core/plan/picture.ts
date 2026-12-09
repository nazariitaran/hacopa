import { type Icons, READINESS_ICONS } from "../icons.ts";
import { CELL_BOLD, type CellPicture, PictureDraft, plainLine } from "../picture.ts";
import { type ColourToken, PLAN_CARD_TOKENS, STATUS_TOKENS } from "../themes/tokens.ts";
import { type CellGeometry, cardLabel } from "./geometry.ts";
import type { PlanGraph } from "./layout.ts";
import { EdgeStyle, edgeCells, edgeGlyph, type PlanRoutes } from "./routing.ts";
import type { PlanTrace } from "./trace.ts";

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

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Each grapheme of the text with the cells it takes, as `textCells` counts them. */
function cellsOf(text: string): Array<readonly [string, number]> {
  const out: Array<readonly [string, number]> = [];
  for (const { segment } of graphemes.segment(text)) {
    const width = Math.min(2, Bun.stringWidth(segment));
    if (width > 0) out.push([segment, width]);
  }
  return out;
}

/**
 * The text over two lines of `width` cells: whole words where they fit, a word wider than a line
 * broken between graphemes, and the second line cut to end in `…` when more is left.
 */
function twoLines(text: string, width: number): [string, string] {
  const lines: string[] = [];
  let line = "";
  let used = 0;
  const breakLine = (): boolean => {
    lines.push(line);
    line = "";
    used = 0;
    return lines.length === 2;
  };
  let more = false;
  words: for (const word of text.split(/\s+/)) {
    if (word === "") continue;
    const cells = cellsOf(word);
    const w = cells.reduce((sum, [, cw]) => sum + cw, 0);
    if (used > 0 && used + 1 + w <= width) {
      line += ` ${word}`;
      used += 1 + w;
      continue;
    }
    // A word no line holds starts where it is, so it wastes no line.
    if (used > 0 && w > width && used + 2 < width) {
      line += " ";
      used += 1;
    } else if (used > 0 && breakLine()) {
      more = true;
      break;
    }
    for (const [segment, cw] of cells) {
      if (used + cw > width && breakLine()) {
        more = true;
        break words;
      }
      line += segment;
      used += cw;
    }
  }
  if (used > 0) lines.push(line);
  const [first = "", second = ""] = lines;
  if (!more) return [first, second];
  let cut = "";
  let cutUsed = 0;
  for (const [segment, cw] of cellsOf(second)) {
    if (cutUsed + cw > width - 1) break;
    cut += segment;
    cutUsed += cw;
  }
  return [first, `${cut.trimEnd()}…`];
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
  const draft = new PictureDraft(viewW, viewH);

  const laneBg = (lane: number): ColourToken =>
    lane < 0 || lane % 2 === 0 ? "background" : "surface";

  graph.laneLabels.forEach((_, lane) => {
    draft.fill(0, (laneTop[lane] ?? 0) - oy, viewW, laneHeight[lane] ?? 0, laneBg(lane));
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
      draft.put(sx, sy, edgeGlyph(bits, style), EDGE_TOKENS[style], on);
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

    draft.fill(x, y, nodeW, nodeH, card);
    for (let row = 0; row < nodeH; row++)
      draft.put(x, y + row, node.outside ? "╎" : "▌", bar, card);
    if (isSelected) {
      const rightChar = node.outside ? "╎" : "▐";
      for (let row = 0; row < nodeH; row++)
        draft.put(x + nodeW - 1, y + row, rightChar, "focus", card);
      const topRow = y - 1;
      const bottomRow = y + nodeH;
      const x1 = Math.max(labelW, x);
      const x2 = Math.min(viewW, x + nodeW);
      if (topRow >= 0 && topRow < viewH) {
        const on = laneBg(rowLane[topRow + oy] ?? -1);
        for (let col = x1; col < x2; col++) draft.put(col, topRow, "▁", "focus", on);
      }
      if (bottomRow >= 0 && bottomRow < viewH) {
        const on = laneBg(rowLane[bottomRow + oy] ?? -1);
        for (let col = x1; col < x2; col++) draft.put(col, bottomRow, "▔", "focus", on);
      }
    }
    if (density === "mini") {
      draft.write(label, x + 1, y, nodeW - 1, title, card, bold);
    } else if (density === "compact") {
      draft.put(x + 2, y, markChar, mark, card);
      const lines = twoLines(`${label} ${plainLine(ticket.title)}`, nodeW - 5);
      lines.forEach((line, row) => {
        draft.write(line, x + 4, y + row, nodeW - 5, title, card, bold);
      });
    } else {
      const lines = twoLines(plainLine(ticket.title), nodeW - 3);
      lines.forEach((line, row) => {
        draft.write(line, x + 2, y + row, nodeW - 3, title, card, bold);
      });
      const meta = [
        label,
        ticket.assignee === null ? "" : `@${plainLine(ticket.assignee)}`,
        node.outside ? "outside" : node.readiness,
      ]
        .filter((part) => part !== "")
        .join(" · ");
      draft.put(x + 2, y + 2, markChar, mark, card);
      draft.write(meta, x + 4, y + 2, nodeW - 5, dim ? "planFaded" : "mutedText", card);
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
      draft.fill(0, rowsTop, labelW, rowsBottom - rowsTop, laneBg(lane));
      // The name sits on the lane's first card row while that row is on screen, then sticks to the top.
      const row = Math.min(rowsBottom - 1, Math.max(rowsTop, (firstRow[lane] ?? laneStart) - oy));
      laneAnchorRows.push(row);
      draft.write(plainLine(name), 1, row, labelW - 2, "text", laneBg(lane), CELL_BOLD);
    });
  }

  const contentBottom = Math.min(viewH, Math.max(0, height - oy));
  const moreLeft = ox > 0;
  const moreRight = ox + viewW < width;
  if (graph.layout.nodes.length > 0 && contentBottom > 0 && viewW > labelW) {
    const cueRows = labelW > 0 ? laneAnchorRows : [Math.floor((contentBottom - 1) / 2)];
    const drawCue = (col: number, glyph: string) => {
      for (let sy = 0; sy < contentBottom; sy++) {
        draft.put(col, sy, " ", "text", laneBg(rowLane[sy + oy] ?? -1));
      }
      for (const row of cueRows) {
        if (row < 0 || row >= contentBottom) continue;
        draft.put(col, row, glyph, "accent", laneBg(rowLane[row + oy] ?? -1), CELL_BOLD);
      }
    };
    if (moreLeft && (!moreRight || viewW >= labelW + 2)) drawCue(labelW, icons.moreLeft);
    if (moreRight) drawCue(viewW - 1, icons.moreRight);
  }

  return draft.finish();
}
