// Paints captured cells to a PNG: an HTML canvas page that headless Chrome screenshots.
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { CapturedFrame } from "@opentui/core";
import { realHome } from "./home.ts";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const FONT_FOLDERS = [join(realHome(), "Library/Fonts"), "/Library/Fonts"];
const FONTS = {
  regular: "FiraCodeNerdFontMono-Regular.ttf",
  bold: "FiraCodeNerdFontMono-Bold.ttf",
};

/** One terminal cell: its text (empty under a wide glyph's second half), colours and attributes. */
export interface Cell {
  readonly text: string;
  readonly fg: readonly number[];
  readonly bg: readonly number[];
  readonly attributes: number;
  readonly width: number;
}

export type Grid = readonly (readonly Cell[])[];

/** The frame as rows of cells, a wide glyph followed by an empty cell. */
export function gridOf(frame: CapturedFrame): Cell[][] {
  const segmenter = new Intl.Segmenter();
  return frame.lines.map((line) => {
    const row: Cell[] = [];
    for (const span of line.spans) {
      const fg = span.fg.toInts();
      const bg = span.bg.toInts();
      for (const { segment } of segmenter.segment(span.text)) {
        const width = Math.max(1, Bun.stringWidth(segment));
        row.push({ text: segment, fg, bg, attributes: span.attributes, width });
        for (let extra = 1; extra < width; extra++) {
          row.push({ text: "", fg, bg, attributes: span.attributes, width: 0 });
        }
      }
    }
    return row.slice(0, frame.cols);
  });
}

export interface Rect {
  readonly top: number;
  readonly left: number;
  readonly rows: number;
  readonly cols: number;
}

export function crop(grid: Grid, rect: Rect): Cell[][] {
  return grid
    .slice(rect.top, rect.top + rect.rows)
    .map((row) => row.slice(rect.left, rect.left + rect.cols));
}

function blank(cell: Cell, background: readonly number[]): boolean {
  return (
    (cell.text === " " || cell.text === "") &&
    (cell.bg[3] === 0 || cell.bg.slice(0, 3).join() === background.slice(0, 3).join())
  );
}

/** The grid without the blank rows below its content and the blank columns either side of it. */
export function trimmed(grid: Grid, background: readonly number[]): Cell[][] {
  let rows = grid.length;
  while (rows > 0 && grid[rows - 1]?.every((cell) => blank(cell, background))) rows--;
  const kept = grid.slice(0, rows);
  let first = Number.POSITIVE_INFINITY;
  let end = 0;
  for (const row of kept) {
    const used = row.map((cell) => !blank(cell, background));
    if (!used.includes(true)) continue;
    first = Math.min(first, used.indexOf(true));
    end = Math.max(end, used.lastIndexOf(true) + 1);
  }
  return kept.map((row) => row.slice(first === Number.POSITIVE_INFINITY ? 0 : first, end));
}

function fontData(file: string): string {
  for (const folder of FONT_FOLDERS) {
    const path = join(folder, file);
    if (existsSync(path)) return readFileSync(path).toString("base64");
  }
  throw new Error(`${file} is not installed; the screenshots use FiraCode Nerd Font Mono`);
}

export interface PaintOptions {
  /** A macOS window with this title around the cells; a plain panel without one. */
  readonly title?: string;
  readonly background: readonly number[];
}

const CELL_WIDTH = 8.5;
const CELL_HEIGHT = 19;
const FONT_SIZE = 14.2;
const MARGIN = 28;
const PADDING = 14;
const TITLE_BAR = 34;

// Runs in the page: draws the cells on a canvas, painting box-drawing and block glyphs itself so
// lines meet across cells as a terminal draws them.
const PAINTER = `
const { cells, cellWidth: W, cellHeight: H, fontSize, background } = DATA;
const canvas = document.getElementById("screen");
const scale = window.devicePixelRatio;
canvas.width = Math.round(cells[0].length * W * scale);
canvas.height = Math.round(cells.length * H * scale);
canvas.style.width = cells[0].length * W + "px";
canvas.style.height = cells.length * H + "px";
const g = canvas.getContext("2d");
g.scale(scale, scale);
const rgba = (c, alpha = 1) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (c[3] / 255) * alpha + ")";
// up, right, down, left: 0 none, 1 light, 2 heavy, 3 double
const BOX = {
  "─": [0,1,0,1], "━": [0,2,0,2], "│": [1,0,1,0], "┃": [2,0,2,0],
  "┌": [0,1,1,0], "┐": [0,0,1,1], "└": [1,1,0,0], "┘": [1,0,0,1],
  "┏": [0,2,2,0], "┓": [0,0,2,2], "┗": [2,2,0,0], "┛": [2,0,0,2],
  "├": [1,1,1,0], "┤": [1,0,1,1], "┬": [0,1,1,1], "┴": [1,1,0,1], "┼": [1,1,1,1],
  "┣": [2,2,2,0], "┫": [2,0,2,2], "┳": [0,2,2,2], "┻": [2,2,0,2], "╋": [2,2,2,2],
  "╴": [0,0,0,1], "╵": [1,0,0,0], "╶": [0,1,0,0], "╷": [0,0,1,0],
  "═": [0,3,0,3], "║": [3,0,3,0], "╔": [0,3,3,0], "╗": [0,0,3,3], "╚": [3,3,0,0], "╝": [3,0,0,3],
  "╠": [3,3,3,0], "╣": [3,0,3,3], "╦": [0,3,3,3], "╩": [3,3,0,3], "╬": [3,3,3,3],
};
const DASHED = { "┄": [0,1,0,1,3], "┅": [0,2,0,2,3], "┈": [0,1,0,1,4], "╌": [0,1,0,1,2], "╍": [0,2,0,2,2], "┆": [1,0,1,0,3], "┇": [2,0,2,0,3], "┊": [1,0,1,0,4], "╎": [1,0,1,0,2], "╏": [2,0,2,0,2] };
const ROUND = { "╭": [1, 1], "╮": [-1, 1], "╰": [1, -1], "╯": [-1, -1] };
function line(x1, y1, x2, y2, width) {
  g.lineWidth = width;
  g.beginPath(); g.moveTo(x1, y1); g.lineTo(x2, y2); g.stroke();
}
function box(spec, x, y) {
  const cx = x + W / 2, cy = y + H / 2;
  const [up, right, down, left, dashes] = spec;
  if (dashes) {
    const vertical = up !== 0;
    const width = Math.max(up, right) === 2 ? 2 : 1;
    for (let i = 0; i < dashes; i++) {
      const a = i / dashes, b = (i + 0.6) / dashes;
      if (vertical) line(cx, y + H * a, cx, y + H * b, width);
      else line(x + W * a, cy, x + W * b, cy, width);
    }
    return;
  }
  const reach = Math.max(up, right, down, left) === 2 ? 1 : 0.5;
  const arms = [[up, cx, y, 0, -1], [right, x + W, cy, 1, 0], [down, cx, y + H, 0, 1], [left, x, cy, -1, 0]];
  for (const [kind, ex, ey, dx, dy] of arms) {
    if (kind === 0) continue;
    if (kind === 3) {
      const ox = dy !== 0 ? 1.5 : 0, oy = dx !== 0 ? 1.5 : 0;
      line(ex - ox, ey - oy, cx - ox - dx * 1.5, cy - oy - dy * 1.5, 1);
      line(ex + ox, ey + oy, cx + ox - dx * 1.5, cy + oy - dy * 1.5, 1);
      continue;
    }
    line(ex, ey, cx - dx * reach, cy - dy * reach, kind === 2 ? 2 : 1);
  }
}
function round([sx, sy], x, y) {
  const cx = x + W / 2, cy = y + H / 2;
  const r = Math.min(W, H) / 2;
  g.lineWidth = 1;
  g.beginPath();
  g.moveTo(sx > 0 ? x + W : x, cy);
  g.lineTo(cx + sx * r, cy);
  g.arcTo(cx, cy, cx, cy + sy * r, r);
  g.lineTo(cx, sy > 0 ? y + H : y);
  g.stroke();
}
const EIGHTHS_UP = "▁▂▃▄▅▆▇█";
const EIGHTHS_LEFT = "▏▎▍▌▋▊▉";
function block(ch, x, y) {
  let i = EIGHTHS_UP.indexOf(ch);
  if (i >= 0) { const h = (H * (i + 1)) / 8; g.fillRect(x, y + H - h, W, h); return true; }
  i = EIGHTHS_LEFT.indexOf(ch);
  if (i >= 0) { g.fillRect(x, y, (W * (i + 1)) / 8, H); return true; }
  switch (ch) {
    case "▀": g.fillRect(x, y, W, H / 2); return true;
    case "▐": g.fillRect(x + W / 2, y, W / 2, H); return true;
    case "▔": g.fillRect(x, y, W, H / 8); return true;
    case "▕": g.fillRect(x + (W * 7) / 8, y, W / 8, H); return true;
    case "░": case "▒": case "▓": {
      const alpha = { "░": 0.25, "▒": 0.5, "▓": 0.75 }[ch];
      const saved = g.globalAlpha; g.globalAlpha = saved * alpha; g.fillRect(x, y, W, H); g.globalAlpha = saved;
      return true;
    }
    case "╱": line(x + W, y, x, y + H, 1); return true;
    case "╲": line(x, y, x + W, y + H, 1); return true;
    case "╳": line(x + W, y, x, y + H, 1); line(x, y, x + W, y + H, 1); return true;
  }
  return false;
}
const BOLD = 1, DIM = 2, ITALIC = 4, UNDERLINE = 8, INVERSE = 32, HIDDEN = 64, STRIKE = 128;
cells.forEach((row, r) => row.forEach((cell, c) => {
  const inverse = cell.attributes & INVERSE;
  const bg = inverse ? cell.fg : cell.bg;
  g.fillStyle = rgba(bg[3] === 0 ? background : bg);
  g.fillRect(c * W, r * H, (cell.width || 1) * W + 0.5, H + 0.5);
}));
g.textBaseline = "middle";
cells.forEach((row, r) => row.forEach((cell, c) => {
  if (cell.text === "" || cell.attributes & HIDDEN) return;
  const x = c * W, y = r * H;
  const fg = cell.attributes & INVERSE ? cell.bg : cell.fg;
  const alpha = cell.attributes & DIM ? 0.55 : 1;
  g.fillStyle = rgba(fg, alpha);
  g.strokeStyle = rgba(fg, alpha);
  g.lineCap = "butt";
  const ch = cell.text;
  if (ch === " ") {}
  else if (BOX[ch]) box(BOX[ch], x, y);
  else if (DASHED[ch]) box(DASHED[ch], x, y);
  else if (ROUND[ch]) round(ROUND[ch], x, y);
  else if (!block(ch, x, y)) {
    g.font = (cell.attributes & ITALIC ? "italic " : "") + (cell.attributes & BOLD ? "700 " : "400 ") + fontSize + "px Term";
    const width = cell.width * W;
    const measured = g.measureText(ch).width;
    const squeeze = measured > width + 0.5 ? width / measured : 1;
    g.save();
    g.translate(x, y + H / 2 + 1);
    g.scale(squeeze, 1);
    g.fillText(ch, squeeze === 1 ? (width - measured) / 2 : 0, 0);
    g.restore();
  }
  if (cell.attributes & UNDERLINE) line(x, y + H - 2.5, x + (cell.width || 1) * W, y + H - 2.5, 1);
  if (cell.attributes & STRIKE) line(x, y + H / 2 + 1, x + (cell.width || 1) * W, y + H / 2 + 1, 1);
}));
document.title = "painted";
`;

/** Writes the cells as a PNG at twice their size, in a window or a panel with a shadow. */
export async function paint(cells: Grid, options: PaintOptions, out: string): Promise<void> {
  const cols = cells[0]?.length ?? 0;
  const width = Math.ceil(cols * CELL_WIDTH + 2 * PADDING + 2 * MARGIN);
  const bar = options.title === undefined ? 0 : TITLE_BAR;
  const height = Math.ceil(cells.length * CELL_HEIGHT + 2 * PADDING + bar + 2 * MARGIN);
  const [r, g, b] = options.background;
  const data = {
    cells,
    cellWidth: CELL_WIDTH,
    cellHeight: CELL_HEIGHT,
    fontSize: FONT_SIZE,
    background: options.background,
  };
  const titleBar =
    options.title === undefined
      ? ""
      : `<div class="bar"><span class="light" style="background:#ff5f57"></span><span class="light" style="background:#febc2e"></span><span class="light" style="background:#28c840"></span><div class="title">${options.title}</div></div>`;
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@font-face { font-family: Term; font-weight: 400; src: url(data:font/ttf;base64,${fontData(FONTS.regular)}); }
@font-face { font-family: Term; font-weight: 700; src: url(data:font/ttf;base64,${fontData(FONTS.bold)}); }
html, body { margin: 0; background: transparent; }
.window { margin: ${MARGIN}px; background: rgb(${r},${g},${b}); border-radius: 10px; overflow: hidden;
  box-shadow: 0 0 0 1px rgba(255,255,255,0.12), 0 10px 28px rgba(0,0,0,0.45); width: max-content; }
.bar { height: ${TITLE_BAR}px; position: relative; display: flex; align-items: center; padding-left: 14px; gap: 8px;
  background: rgba(255,255,255,0.03); border-bottom: 1px solid rgba(255,255,255,0.08); }
.light { width: 12px; height: 12px; border-radius: 50%; display: inline-block; }
.title { position: absolute; left: 0; right: 0; text-align: center; font: 500 13px -apple-system, "Helvetica Neue", sans-serif;
  color: rgba(255,255,255,0.55); pointer-events: none; }
.screen { padding: ${PADDING}px; }
canvas { display: block; }
</style></head><body><div class="window">${titleBar}<div class="screen"><canvas id="screen"></canvas></div></div>
<script>
const DATA = ${JSON.stringify(data)};
Promise.all([document.fonts.load("400 14px Term"), document.fonts.load("700 14px Term")]).then(() => {
${PAINTER}
});
</script></body></html>`;
  const folder = mkdtempSync(join(tmpdir(), "hacopa-shot-"));
  const page = join(folder, "shot.html");
  writeFileSync(page, html);
  rmSync(out, { force: true });
  const run = Bun.spawn(
    [
      CHROME,
      "--headless",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=2",
      "--default-background-color=00000000",
      `--window-size=${width},${height}`,
      "--virtual-time-budget=5000",
      `--screenshot=${out}`,
      `file://${page}`,
    ],
    // In the shot scripts' temporary home folder Chrome finds no keychain, and macOS asks for one.
    { stdout: "ignore", stderr: "pipe", env: { ...process.env, HOME: realHome() } },
  );
  try {
    if ((await run.exited) !== 0 || !existsSync(out)) {
      throw new Error(`Chrome did not write ${out}: ${await new Response(run.stderr).text()}`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}

export interface CollageLayer {
  readonly path: string;
  readonly style: string;
}

/** Composites PNG layers onto a transparent 2x canvas via headless Chrome. */
export async function paintCollage(
  layers: readonly CollageLayer[],
  size: { readonly width: number; readonly height: number },
  out: string,
): Promise<void> {
  const images = layers
    .map((layer) => `<img src="file://${layer.path}" style="${layer.style}" alt="">`)
    .join("");
  const html = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
html, body { margin: 0; width: ${size.width}px; height: ${size.height}px; background: transparent; overflow: hidden; }
.stage { position: relative; width: ${size.width}px; height: ${size.height}px; }
.stage img { position: absolute; display: block; height: auto; }
</style></head><body><div class="stage">${images}</div></body></html>`;
  const folder = mkdtempSync(join(tmpdir(), "hacopa-collage-"));
  const page = join(folder, "collage.html");
  writeFileSync(page, html);
  rmSync(out, { force: true });
  const run = Bun.spawn(
    [
      CHROME,
      "--headless",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=2",
      "--default-background-color=00000000",
      `--window-size=${size.width},${size.height}`,
      "--virtual-time-budget=5000",
      `--screenshot=${out}`,
      `file://${page}`,
    ],
    { stdout: "ignore", stderr: "pipe", env: { ...process.env, HOME: realHome() } },
  );
  try {
    if ((await run.exited) !== 0 || !existsSync(out)) {
      throw new Error(`Chrome did not write ${out}: ${await new Response(run.stderr).text()}`);
    }
  } finally {
    rmSync(folder, { recursive: true, force: true });
  }
}
