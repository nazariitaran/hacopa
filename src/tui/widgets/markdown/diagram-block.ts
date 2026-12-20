// A mermaid fence drawn as its diagram at the reader's width. Pure: no OpenTUI or React.

import { plainLine } from "../../../core/drawing/picture.ts";
import type { Icons } from "../../../core/icons.ts";
import { type Diagram, diagramOf, problemLines } from "../../../core/markdown/diagram/diagram.ts";
import { fenceLine, mermaidFences } from "../../../core/markdown/diagram/fences.ts";
import { diagramPicture } from "../../../core/markdown/diagram/picture.ts";
import { type Rect, type Scene, sceneBounds } from "../../../core/markdown/diagram/scene.ts";
import { DIAGRAM_KIND_NAMES } from "../../../core/markdown/diagram/source.ts";
import type { CodeBlock, ParsedPage } from "../../../core/markdown/segments.ts";
import { pictureLines } from "./picture-lines.ts";
import {
  cutRuns,
  type FenceView,
  type PageLine,
  padRuns,
  type RunStyle,
  runsWidth,
  type Stop,
  type StopActions,
  stacked,
} from "./runs.ts";
import { wrapTokens } from "./wrap.ts";

declare module "./runs.ts" {
  interface ReaderData {
    /**
     * Opens full screen the page's diagram at that index among its mermaid fences, as
     * `mermaidFences()` lists them.
     */
    openDiagram?(index: number): void;
  }
}

const NAME: RunStyle = { fg: "accent", bold: true };
const EXPAND: RunStyle = { fg: "accent" };
const MUTED: RunStyle = { fg: "mutedText" };
const TEXT: RunStyle = { fg: "text" };
const FRAME: RunStyle = { fg: "border" };
/** Blank cells between the frame's sides and the picture. */
const FRAME_ROOM = 1;
/** The cells the frame's sides and room take from the width. */
const FRAME_CELLS = 2 * (1 + FRAME_ROOM);
/** The share of the screen's rows a diagram's picture takes at most. */
const SCREEN_SHARE = 0.8;
/** The rows a picture is given however short the screen. */
const LEAST_ROWS = 16;
/** Assumed when the reader does not know the screen's height. */
const DEFAULT_SCREEN_ROWS = 24;

/** A diagram at one detail, with the lines it was last drawn as. */
interface Drawn {
  readonly diagram: Diagram;
  readonly scene: Scene | null;
  readonly bounds: Rect;
  last?: {
    readonly width: number;
    readonly height: number;
    readonly icons: Icons;
    readonly lines: PageLine[];
  };
}

/** A fence's source and its diagram at each detail asked for. */
interface Fenced {
  readonly source: string;
  full?: Drawn;
  compact?: Drawn;
}

const byBlock = new WeakMap<CodeBlock, Fenced>();
// A write to the page parses it again, giving every fence a new node: the fences it left as they
// were find their diagrams here by source, so they are not laid out and routed again.
const recent = new Map<string, Fenced>();
const MOST_RECENT = 16;

function fencedOf(block: CodeBlock): Fenced {
  const held = byBlock.get(block);
  if (held !== undefined) return held;
  const source = block.lines.join("\n");
  const fenced = recent.get(source) ?? { source };
  recent.delete(source);
  recent.set(source, fenced);
  if (recent.size > MOST_RECENT) recent.delete(recent.keys().next().value as string);
  byBlock.set(block, fenced);
  return fenced;
}

function drawnOf(fenced: Fenced, detail: "full" | "compact"): Drawn {
  const held = fenced[detail];
  if (held !== undefined) return held;
  const diagram = diagramOf(fenced.source, detail);
  const { scene } = diagram;
  const drawn: Drawn = {
    diagram,
    scene,
    bounds: scene === null ? { x: 0, y: 0, w: 0, h: 0 } : sceneBounds(scene),
  };
  fenced[detail] = drawn;
  return drawn;
}

/** Full detail when it fits the width; else compact when that fits; else full, cut. */
function fitting(fenced: Fenced, width: number): Drawn {
  const full = drawnOf(fenced, "full");
  if (full.bounds.w <= width) return full;
  const compact = drawnOf(fenced, "compact");
  if (compact.scene !== null && compact.bounds.w <= width) return compact;
  return full;
}

/** The scene's bounds as lines, cut at the width and the rows with an overflow cue where cut. */
function linesOf(
  drawn: Drawn,
  scene: Scene,
  width: number,
  rows: number,
  icons: Icons,
): PageLine[] {
  const shown = Math.min(drawn.bounds.w, width);
  const height = Math.min(drawn.bounds.h, rows);
  const last = drawn.last;
  if (last?.width === shown && last.height === height && last.icons === icons) return last.lines;
  const { bounds } = drawn;
  const lines = pictureLines(
    diagramPicture({
      scene,
      width: shown,
      height,
      left: bounds.x,
      top: bounds.y,
      bounds,
      icons,
    }),
  );
  drawn.last = { width: shown, height, icons, lines };
  return lines;
}

/** The rows a diagram's picture takes at most: a share of the screen, so text stays around it. */
function mostRows(screenRows: number | undefined): number {
  return Math.max(LEAST_ROWS, Math.floor((screenRows ?? DEFAULT_SCREEN_ROWS) * SCREEN_SHARE));
}

/**
 * Lines in a thin border with a cell of room each side, as wide as the widest. Too narrow for the
 * border, room and a cell of picture, the lines are left bare.
 */
function framed(lines: readonly PageLine[], width: number): PageLine[] {
  if (width <= FRAME_CELLS) return [...lines];
  let inner = 0;
  for (const line of lines) inner = Math.max(inner, runsWidth(line.runs));
  inner = Math.min(inner, width - FRAME_CELLS);
  const room = " ".repeat(FRAME_ROOM);
  const rule = "─".repeat(inner + 2 * FRAME_ROOM);
  return [
    { runs: [{ text: `┌${rule}┐`, style: FRAME }] },
    ...lines.map((line) => ({
      runs: [
        { text: `│${room}`, style: FRAME },
        ...padRuns(line.runs, inner, TEXT),
        { text: `${room}│`, style: FRAME },
      ],
    })),
    { runs: [{ text: `└${rule}┘`, style: FRAME }] },
  ];
}

// Each fence's index among the page's mermaid fences, listed once per parsed page.
const indexes = new WeakMap<ParsedPage, ReadonlyMap<CodeBlock, number>>();

function fenceIndex(page: ParsedPage, block: CodeBlock): number | undefined {
  let held = indexes.get(page);
  if (held === undefined) {
    held = new Map(mermaidFences(page).map((fence) => [fence.block, fence.index]));
    indexes.set(page, held);
  }
  return held.get(block);
}

function line(text: string, style: RunStyle, width: number): PageLine {
  return { runs: cutRuns([{ text, style }], width, true, style) };
}

function captionLine(text: string, width: number, expandIcon?: string): PageLine {
  if (expandIcon === undefined || width <= 2) return line(text, NAME, width);
  return {
    runs: [
      ...cutRuns([{ text, style: NAME }], width - 2, true, NAME),
      { text: ` ${expandIcon}`, style: EXPAND },
    ],
  };
}

function captionOf(diagram: Diagram): string {
  const title = diagram.title === null ? "" : plainLine(diagram.title).trim();
  if (title.length > 0) return title;
  return diagram.kind === null ? "" : DIAGRAM_KIND_NAMES[diagram.kind];
}

const sourceKey = (key: string) => `${key}:source`;

/**
 * A fence of a kind drawn: a caption, then the diagram cropped to what it draws in a thin frame, cut
 * to the width and to a share of the screen's rows, the lines of its source it does not read and its
 * notes muted below. `enter`, a click on the caption and a click on the framed drawing open the
 * diagram full screen when the reader's data can. A fence with no scene draws as code.
 */
export const DIAGRAM_VIEW: FenceView = {
  layout(fence, context) {
    const fenced = fencedOf(fence.block);
    const full = drawnOf(fenced, "full");
    if (full.scene === null) return undefined;
    const { width } = context;
    const key = sourceKey(fence.key);
    const showsSource = context.state.get(key, false);
    const open = context.data.openDiagram;
    const index = open === undefined ? undefined : fenceIndex(fence.page, fence.block);

    const caption = captionLine(
      captionOf(full.diagram),
      width,
      index === undefined ? undefined : context.icons.expand,
    );
    const stops: Stop[] = [];
    const opening = open === undefined || index === undefined ? undefined : () => open(index);
    if (opening !== undefined) {
      const actions: StopActions = { act: opening, click: opening };
      stops.push({
        key: `${fence.key}:diagram`,
        line: 0,
        height: 1,
        from: 0,
        to: Math.max(1, runsWidth(caption.runs)),
        actions,
      });
    }
    const head = { lines: [caption], stops };
    if (showsSource) return stacked([head, fence.code(width)]);

    const pictureWidth = width <= FRAME_CELLS ? width : width - FRAME_CELLS;
    const drawn = fitting(fenced, pictureWidth);
    const scene = drawn.scene;
    if (scene === null) return undefined;
    const picture = framed(
      linesOf(drawn, scene, pictureWidth, mostRows(context.screenRows), context.icons),
      width,
    );
    const lines = [caption, ...picture];
    if (opening !== undefined && picture.length > 0) {
      stops.push({
        key: `${fence.key}:picture`,
        line: 1,
        height: picture.length,
        from: 0,
        to: picture.reduce((most, each) => Math.max(most, runsWidth(each.runs)), 1),
        actions: { click: opening },
        clickOnly: true,
      });
    }
    const problems = problemLines(drawn.diagram.problems, fenceLine(fence.block));
    for (const note of [...problems, ...drawn.diagram.notes]) {
      for (const runs of wrapTokens([{ text: plainLine(note) }], MUTED, width, undefined)) {
        lines.push({ runs });
      }
    }
    return { lines, stops };
  },
  reveal: (key) => [{ key: sourceKey(key), value: true }],
  hidesCode(block, key, state) {
    if (state.get<boolean>(sourceKey(key), false)) return false;
    return drawnOf(fencedOf(block), "full").scene !== null;
  },
};
