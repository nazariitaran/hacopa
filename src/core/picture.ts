import { sanitize } from "./sanitize.ts";
import type { ColourToken } from "./themes/tokens.ts";

/** A cell's attributes, as bits. */
export const CELL_BOLD = 1;

/**
 * A drawing in terminal cells, row by row, with theme tokens for colours: what a canvas copies into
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

/** Direction bits of a line cell: the sides the line leaves it by. */
export const LINE_N = 1;
export const LINE_E = 2;
export const LINE_S = 4;
export const LINE_W = 8;

/** Box-drawing characters by direction bits; a lone bit draws as a full line. */
export const LIGHT_LINES = [
  " ",
  "│",
  "─",
  "╰",
  "│",
  "│",
  "╭",
  "├",
  "─",
  "╯",
  "─",
  "┴",
  "╮",
  "┤",
  "┬",
  "┼",
] as const;
export const HEAVY_LINES = [
  " ",
  "┃",
  "━",
  "┗",
  "┃",
  "┃",
  "┏",
  "┣",
  "━",
  "┛",
  "━",
  "┻",
  "┓",
  "┫",
  "┳",
  "╋",
] as const;

const ELLIPSIS = "…";
const PRINTABLE_ASCII = /^[\x20-\x7e]*$/;
const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** Stored text as one line with no escape sequence or control character. */
export function plainLine(text: string): string {
  return sanitize(text).replace(/[\n\t]/g, " ");
}

/**
 * The text as cells, at most `max` of them and cut with `…` when it is wider: each a grapheme, and ""
 * after a wide one for the cell it covers. A grapheme that takes no cell is dropped.
 */
export function textCells(text: string, max: number): string[] {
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
 * A picture being drawn: writes outside it are dropped, and `finish()` blanks half a wide grapheme
 * that the picture's edge cut or a later write covered.
 */
export class PictureDraft {
  readonly width: number;
  readonly height: number;
  private readonly chars: string[];
  private readonly fg: ColourToken[];
  private readonly bg: ColourToken[];
  private readonly attributes: Uint8Array;
  // The cells that start a wide grapheme, so a later write over half of one can be mended.
  private readonly wide: Uint8Array;

  constructor(width: number, height: number) {
    this.width = Math.max(0, width);
    this.height = Math.max(0, height);
    const size = this.width * this.height;
    this.chars = new Array<string>(size).fill(" ");
    this.fg = new Array<ColourToken>(size).fill("text");
    this.bg = new Array<ColourToken>(size).fill("background");
    this.attributes = new Uint8Array(size);
    this.wide = new Uint8Array(size);
  }

  put(
    x: number,
    y: number,
    char: string,
    fg: ColourToken,
    bg: ColourToken,
    attributes = 0,
    wide = false,
  ): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return;
    const i = y * this.width + x;
    this.chars[i] = char;
    this.fg[i] = fg;
    this.bg[i] = bg;
    this.attributes[i] = attributes;
    this.wide[i] = wide ? 1 : 0;
  }

  /** Blanks a rectangle on `bg`. */
  fill(x: number, y: number, w: number, h: number, bg: ColourToken): void {
    const x1 = Math.max(0, x);
    const x2 = Math.min(this.width, x + w);
    for (let row = Math.max(0, y); row < Math.min(this.height, y + h); row++) {
      for (let i = row * this.width + x1; i < row * this.width + x2; i++) {
        this.chars[i] = " ";
        this.fg[i] = "text";
        this.bg[i] = bg;
        this.attributes[i] = 0;
        this.wide[i] = 0;
      }
    }
  }

  /** Writes the cells of `textCells()`. */
  cells(
    cells: readonly string[],
    x: number,
    y: number,
    fg: ColourToken,
    bg: ColourToken,
    attributes = 0,
  ): void {
    for (let k = 0; k < cells.length; k++) {
      this.put(x + k, y, cells[k] as string, fg, bg, attributes, cells[k + 1] === "");
    }
  }

  /** Writes text in at most `max` cells, cut with `…`. */
  write(
    text: string,
    x: number,
    y: number,
    max: number,
    fg: ColourToken,
    bg: ColourToken,
    attributes = 0,
  ): void {
    this.cells(textCells(text, max), x, y, fg, bg, attributes);
  }

  finish(): CellPicture {
    const { width, chars, wide } = this;
    for (let i = 0; i < chars.length; i++) {
      const x = i % width;
      if (chars[i] === "" && (x === 0 || wide[i - 1] === 0)) chars[i] = " ";
      else if (wide[i] === 1 && (x === width - 1 || chars[i + 1] !== "")) chars[i] = " ";
    }
    return {
      width,
      height: this.height,
      chars,
      fg: this.fg,
      bg: this.bg,
      attributes: this.attributes,
    };
  }
}
