// Inline text wrapped at word boundaries by display width. Pure.
import type { Inline } from "../../../core/markdown/segments.ts";
import { cells, graphemesOf, type Run, type RunStyle } from "./runs.ts";

/** How a token draws inside a block whose text has `base`. */
export function tokenStyle(token: Inline, base: RunStyle): RunStyle {
  let style: RunStyle = base;
  if (token.href !== undefined || token.page !== undefined || token.ticket !== undefined) {
    style = { ...style, fg: "accent", underline: true };
  } else if (token.image !== undefined) {
    style = { ...style, fg: "mutedText", italic: true };
  }
  if (token.code === true) style = { ...style, bg: "surface" };
  if (token.bold === true) style = { ...style, bold: true };
  if (token.italic === true) style = { ...style, italic: true };
  if (token.strike === true) style = { ...style, strike: true };
  return style;
}

/** A stretch of one style in a word, with the column in its segment where it starts. */
interface Piece {
  text: string;
  cells: number;
  readonly style: RunStyle;
  readonly column: number;
}

const SPACE = 32;
const TAB = 9;
const NEWLINE = 10;

/**
 * Builds lines of runs from text fed a stretch at a time. A word is held until a space, a line
 * break or a wide grapheme ends it, then placed on the line when it fits and on the next one when
 * not; a word wider than the line is cut between graphemes. Runs of one style that follow each
 * other in the segment are one run.
 */
class Wrapper {
  private readonly out: Run[][] = [];
  private line: Run[] = [];
  private used = 0;
  private runText = "";
  private runStyle: RunStyle | undefined;
  private runColumn = 0;
  private runEnd = -1;
  private readonly word: Piece[] = [];
  private wordCells = 0;
  private space: Piece | undefined;

  constructor(
    private readonly width: number,
    private readonly segment: string | undefined,
  ) {}

  /** Feeds text of one style that starts at `column` of the segment; returns where it ends. */
  feed(text: string, style: RunStyle, start: number, keepSpaces: boolean): number {
    let column = start;
    const n = text.length;
    let i = 0;
    while (i < n) {
      const c = text.charCodeAt(i);
      if (c === NEWLINE) {
        this.endWord();
        this.space = undefined;
        this.next();
        i++;
        continue;
      }
      if (c === SPACE || c === TAB) {
        let j = i;
        let spaces = 0;
        while (j < n) {
          const d = text.charCodeAt(j);
          if (d === SPACE) spaces++;
          else if (d !== TAB) break;
          j++;
        }
        this.endWord();
        const shown = keepSpaces ? text.slice(i, j).replace(/\t/g, " ") : " ";
        this.space = { text: shown, cells: shown.length, style, column };
        column += spaces;
        i = j;
        continue;
      }
      let j = i;
      let ascii = true;
      while (j < n) {
        const d = text.charCodeAt(j);
        if (d === SPACE || d === TAB || d === NEWLINE) break;
        if (d < 0x20 || d > 0x7e) ascii = false;
        j++;
      }
      const chunk = text.slice(i, j);
      if (ascii) {
        this.addToWord(chunk, chunk.length, style, column);
        column += chunk.length;
      } else {
        for (const grapheme of graphemesOf(chunk)) {
          // A wide grapheme, as in CJK text, may start or end a line with no space beside it.
          const wide = grapheme.cells > 1;
          if (wide) this.endWord();
          this.addToWord(grapheme.text, grapheme.cells, style, column);
          if (wide) this.endWord();
          column += grapheme.cells;
        }
      }
      i = j;
    }
    return column;
  }

  /** Text cut between graphemes to fill each line, its spaces kept. */
  long(text: string, style: RunStyle, start: number): void {
    let column = start;
    if (/^[\x20-\x7e]*$/.test(text)) {
      let i = 0;
      while (i < text.length) {
        if (this.used >= this.width) this.next();
        const take = Math.min(text.length - i, this.width - this.used);
        this.emit(text.slice(i, i + take), take, style, column);
        column += take;
        i += take;
      }
      return;
    }
    for (const grapheme of graphemesOf(text)) {
      if (this.used > 0 && this.used + grapheme.cells > this.width) this.next();
      // A grapheme wider than the whole line, as CJK at one cell, shows as `…`.
      if (grapheme.cells > this.width) this.emit("…", 1, style, column);
      else this.emit(grapheme.text, grapheme.cells, style, column);
      column += grapheme.cells;
    }
  }

  private addToWord(text: string, cells: number, style: RunStyle, column: number): void {
    const last = this.word.at(-1);
    if (last !== undefined && last.style === style && last.column + last.cells === column) {
      last.text += text;
      last.cells += cells;
    } else {
      this.word.push({ text, cells, style, column });
    }
    this.wordCells += cells;
  }

  private endWord(): void {
    if (this.word.length === 0) return;
    const space = this.used > 0 ? this.space : undefined;
    const gap = space === undefined ? 0 : space.cells;
    if (this.used + gap + this.wordCells <= this.width) {
      if (space !== undefined) this.emit(space.text, space.cells, space.style, space.column);
      for (const piece of this.word) this.emit(piece.text, piece.cells, piece.style, piece.column);
    } else {
      if (this.used > 0) this.next();
      if (this.wordCells <= this.width) {
        for (const piece of this.word) {
          this.emit(piece.text, piece.cells, piece.style, piece.column);
        }
      } else {
        for (const piece of this.word) this.long(piece.text, piece.style, piece.column);
      }
    }
    this.word.length = 0;
    this.wordCells = 0;
    this.space = undefined;
  }

  private emit(text: string, cells: number, style: RunStyle, column: number): void {
    if (this.runStyle === style && this.runEnd === column) {
      this.runText += text;
    } else {
      this.endRun();
      this.runText = text;
      this.runStyle = style;
      this.runColumn = column;
    }
    this.runEnd = column + cells;
    this.used += cells;
  }

  private endRun(): void {
    const style = this.runStyle;
    if (style !== undefined && this.runText.length > 0) {
      this.line.push(
        this.segment === undefined
          ? { text: this.runText, style }
          : { text: this.runText, style, segment: this.segment, column: this.runColumn },
      );
    }
    this.runText = "";
    this.runStyle = undefined;
    this.runEnd = -1;
  }

  next(): void {
    this.endRun();
    this.out.push(this.line);
    this.line = [];
    this.used = 0;
  }

  end(): Run[][] {
    this.endWord();
    if (this.line.length > 0 || this.runText.length > 0 || this.out.length === 0) this.next();
    return this.out;
  }
}

/**
 * Inline tokens wrapped at word boundaries to `width` display cells; a word wider than the width is
 * cut between graphemes. `"\n"` in a token is a hard break. Each run has the segment's key and its
 * column in the segment's text.
 */
export function wrapTokens(
  tokens: readonly Inline[],
  base: RunStyle,
  width: number,
  segment: string | undefined,
): Run[][] {
  const wrapper = new Wrapper(Math.max(1, width), segment);
  let column = 0;
  for (const token of tokens) {
    column = wrapper.feed(token.text, tokenStyle(token, base), column, token.code === true);
  }
  return wrapper.end();
}

/** A line of text cut between graphemes at `width` cells, its spaces kept and tabs made 4 spaces. */
export function wrapChars(
  text: string,
  style: RunStyle,
  width: number,
  segment: string | undefined,
): Run[][] {
  const wrapper = new Wrapper(Math.max(1, width), segment);
  wrapper.long(text.replace(/\t/g, "    "), style, 0);
  return wrapper.end();
}

/**
 * A line of stretches in their own styles, cut between graphemes at `width` cells, as `wrapChars()`
 * cuts one; its text has no tab. Each run's column counts from the line's start.
 */
export function wrapPieces(
  pieces: readonly { readonly text: string; readonly style: RunStyle }[],
  width: number,
  segment: string | undefined,
): Run[][] {
  const wrapper = new Wrapper(Math.max(1, width), segment);
  let column = 0;
  for (const piece of pieces) {
    wrapper.long(piece.text, piece.style, column);
    column += cells(piece.text);
  }
  return wrapper.end();
}
