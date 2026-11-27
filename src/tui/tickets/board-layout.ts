import type { StatusRecord } from "../../core/status.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { type StatusGroup, ticketsByStatus } from "../state/tickets.ts";
import { cut, lineWidth, oneLine } from "../widgets/cut.ts";

// The board's geometry, apart from React: its columns, where a ticket stands, and which columns and
// cards are on screen.

/** The least width of a column, in cells. */
export const COLUMN_MIN_WIDTH = 24;
/** The cells between two columns. */
export const COLUMN_GAP = 1;
/** The cells of the mark at each side that says columns are hidden there. */
export const SIDE_MARK = 1;
/** The cells of a column's borders, a card's borders and its horizontal padding. */
const CARD_FRAME_SIDES = 6;
/** The least height of a card: top border, one title line, bottom border. */
export const CARD_HEIGHT = 3;
/** The lines a column takes beside its cards: its top border, its header and its bottom border. */
export const COLUMN_CHROME = 3;

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });

/** The inner text width of a card in a board of `bodyWidth` cells showing `shown` columns. */
export function cardInnerWidth(bodyWidth: number, shown: number, sideways: boolean): number {
  if (shown <= 0) return 1;
  const available = sideways
    ? bodyWidth - 2 * SIDE_MARK - (shown + 1) * COLUMN_GAP
    : bodyWidth - (shown - 1) * COLUMN_GAP;
  return Math.max(1, Math.floor(available / shown) - CARD_FRAME_SIDES);
}

/**
 * Splits a card's title across one or two lines inside `width` cells, beside `id` on line 1.
 * Line 2 is cut with `…` when the title does not fit in two lines.
 */
export function wrapCardTitle(
  id: string,
  title: string,
  width: number,
): readonly [string] | readonly [string, string] {
  const clean = oneLine(title).trimEnd();
  const firstRoom = Math.max(1, width - lineWidth(id) - 1);
  if (Bun.stringWidth(clean) <= firstRoom) return [clean];

  let used = 0;
  let fitEnd = 0;
  let breakEnd = -1;
  let breakNext = -1;
  let inSpace = false;
  let hasWord = false;
  let brokeAtEndSpace = false;

  for (const { segment, index } of graphemes.segment(clean)) {
    const space = segment === " ";
    const cells = Bun.stringWidth(segment);
    if (used + cells > firstRoom) {
      if (space && hasWord) brokeAtEndSpace = true;
      break;
    }
    if (space) {
      if (hasWord && !inSpace) breakEnd = index;
      inSpace = true;
      if (hasWord) breakNext = index + segment.length;
    } else {
      hasWord = true;
      inSpace = false;
    }
    used += cells;
    fitEnd = index + segment.length;
  }

  let splitEnd: number;
  let restStart: number;
  if (brokeAtEndSpace) {
    splitEnd = fitEnd;
    restStart = fitEnd;
  } else if (breakEnd > 0) {
    splitEnd = breakEnd;
    restStart = breakNext;
  } else if (fitEnd > 0) {
    splitEnd = fitEnd;
    restStart = fitEnd;
  } else {
    const firstSegment = graphemes.segment(clean)[Symbol.iterator]().next().value;
    const step = firstSegment === undefined ? 1 : firstSegment.segment.length;
    splitEnd = step;
    restStart = step;
  }

  const first = clean.slice(0, splitEnd).trimEnd();
  const rest = clean.slice(restStart).trimStart();
  if (rest === "") return [first];
  return [first, cut(rest, Math.max(1, width))];
}

/** Whether a card's title takes 1 or 2 lines inside `width` cells, without full wrapping. */
function titleLineCount(id: string, title: string, width: number): 1 | 2 {
  const clean = oneLine(title).trimEnd();
  const firstRoom = Math.max(1, width - lineWidth(id) - 1);
  return Bun.stringWidth(clean) <= firstRoom ? 1 : 2;
}

/**
 * A ticket's card height in lines: borders, one or two title lines, a tags/assignee line when
 * either is set, and a milestone line when set.
 */
export function cardHeight(ticket: TicketRecord, titleWidth?: number): number {
  const titleLines =
    titleWidth === undefined ? 1 : titleLineCount(`#${ticket.id}`, ticket.title, titleWidth);
  const meta = ticket.tags.length > 0 || ticket.assignee !== null ? 1 : 0;
  const milestone = ticket.milestone !== null ? 1 : 0;
  return 2 + titleLines + meta + milestone;
}

/** One column per status outside the backlog category, in status order, each in rank order. */
export interface BoardColumns {
  readonly columns: readonly StatusGroup[];
  /** Each ticket's column and card, by id. */
  readonly places: ReadonlyMap<number, BoardPlace>;
}

export interface BoardPlace {
  readonly column: number;
  /** The card's index in its column; -1 for no card, on an empty column. */
  readonly card: number;
}

// The state replaces the tickets array on every change, so a result kept by array stays right.
const boards = new WeakMap<
  readonly TicketRecord[],
  { statuses: readonly StatusRecord[]; board: BoardColumns }
>();

export function boardColumns(
  tickets: readonly TicketRecord[],
  statuses: readonly StatusRecord[],
): BoardColumns {
  const kept = boards.get(tickets);
  if (kept !== undefined && kept.statuses === statuses) return kept.board;
  const shown = statuses.filter((status) => status.category !== "backlog");
  const columns = ticketsByStatus(tickets, shown);
  const places = new Map<number, BoardPlace>();
  for (const [column, group] of columns.entries()) {
    for (const [card, ticket] of group.tickets.entries()) places.set(ticket.id, { column, card });
  }
  const board = { columns, places };
  boards.set(tickets, { statuses, board });
  return board;
}

/**
 * Where the board opens with no selection: the first card of the first non-complete column that
 * holds one, else the first card of any column, else parked on the first column.
 */
export function initialBoardCursor(board: BoardColumns): {
  readonly column: number;
  readonly card: number;
  readonly id: number | null;
} {
  const active = board.columns.findIndex(
    (group) => group.status.category !== "complete" && group.tickets.length > 0,
  );
  const column =
    active >= 0 ? active : board.columns.findIndex((group) => group.tickets.length > 0);
  const first = column >= 0 ? board.columns[column]?.tickets[0] : undefined;
  return first === undefined
    ? { column: 0, card: -1, id: null }
    : { column, card: 0, id: first.id };
}

/**
 * How many columns of `count` are shown in `width` cells: all when they fit, else as many as fit
 * beside a mark at each side, every two apart by the gap.
 */
export function columnsShown(width: number, count: number): number {
  if (count * COLUMN_MIN_WIDTH + (count - 1) * COLUMN_GAP <= width) return count;
  const room = width - 2 * SIDE_MARK - COLUMN_GAP;
  return Math.max(1, Math.min(count, Math.floor(room / (COLUMN_MIN_WIDTH + COLUMN_GAP))));
}

/** The first of `shown` items of `count`, moved as little as it takes to show `at`, and clamped. */
export function reveal(first: number, at: number, shown: number | undefined, count: number) {
  let next = first;
  if (at >= 0 && at < next) next = at;
  if (at >= 0 && shown !== undefined && at >= next + shown) next = at - shown + 1;
  return clampFirst(next, shown, count);
}

/** The first of `shown` items of `count`, kept so that no blank space follows the last. */
export function clampFirst(first: number, shown: number | undefined, count: number): number {
  const most = shown === undefined ? count - 1 : count - shown;
  return Math.max(0, Math.min(first, most));
}

// A column's cards differ in height, so what fits is counted in lines: `room` is the lines a column
// has for its cards and any overflow cues, undefined before it is laid out.

export interface ColumnSlice {
  /** Whole cards shown from `top`; undefined before layout. */
  readonly count: number | undefined;
  /** Cards out of view above `top`. */
  readonly above: number;
  /** Cards out of view below the last shown card. */
  readonly below: number;
}

/** Which cards fit from `top` in `room`, reserving a line for the above/below cue when needed. */
export function columnSlice(
  cards: readonly TicketRecord[],
  top: number,
  room: number | undefined,
  titleWidth?: number,
): ColumnSlice {
  if (cards.length === 0) return { count: 0, above: 0, below: 0 };
  const above = Math.max(0, Math.min(top, cards.length));
  if (room === undefined) return { count: undefined, above, below: 0 };
  const aboveRow = above > 0 ? 1 : 0;
  const remaining = cards.length - above;
  let allUsed = 0;
  let allFit = true;
  for (let at = above; at < cards.length; at++) {
    allUsed += cardHeight(cards[at] as TicketRecord, titleWidth);
    if (allUsed > room - aboveRow) {
      allFit = false;
      break;
    }
  }
  if (allFit) return { count: remaining, above, below: 0 };
  const budget = Math.max(0, room - aboveRow - 1);
  let used = 0;
  let count = 0;
  for (let at = above; at < cards.length; at++) {
    used += cardHeight(cards[at] as TicketRecord, titleWidth);
    if (used > budget && count > 0) break;
    count++;
  }
  return { count, above, below: remaining - count };
}

/** How many whole cards from `top` fit in `room`; at least one while there is a card there. */
export function cardsFrom(
  cards: readonly TicketRecord[],
  top: number,
  room: number | undefined,
  titleWidth?: number,
): number | undefined {
  return columnSlice(cards, top, room, titleWidth).count;
}

/**
 * How far page-up moves from card `at`: to the first card of the screenful that ends just above
 * it. Counting from the current top instead would make page-up shorter than the page-down before
 * it, since a scrolled column gives a row to the cue of the cards above.
 */
export function pageUpFrom(
  cards: readonly TicketRecord[],
  at: number,
  room: number | undefined,
  titleWidth?: number,
): number | undefined {
  if (room === undefined || at <= 0) return undefined;
  return Math.max(1, at - topEndingAt(cards, at - 1, room, titleWidth));
}

/** The first card of the cards that fit in `room` and end with card `last`. */
function topEndingAt(
  cards: readonly TicketRecord[],
  last: number,
  room: number,
  titleWidth?: number,
): number {
  const belowRow = last < cards.length - 1 ? 1 : 0;
  let fromZero = 0;
  let fitsFromZero = true;
  for (let at = 0; at <= last; at++) {
    fromZero += cardHeight(cards[at] as TicketRecord, titleWidth);
    if (fromZero > room - belowRow) {
      fitsFromZero = false;
      break;
    }
  }
  if (fitsFromZero) return 0;
  const budget = Math.max(0, room - 1 - belowRow);
  let used = cardHeight(cards[last] as TicketRecord, titleWidth);
  let top = last;
  while (top > 1) {
    used += cardHeight(cards[top - 1] as TicketRecord, titleWidth);
    if (used > budget) break;
    top--;
  }
  return top;
}

/** A column's first card, kept so that no blank space follows its last. */
export function clampTop(
  top: number,
  cards: readonly TicketRecord[],
  room: number | undefined,
  titleWidth?: number,
) {
  if (cards.length === 0) return 0;
  const most =
    room === undefined ? cards.length - 1 : topEndingAt(cards, cards.length - 1, room, titleWidth);
  return Math.max(0, Math.min(top, most));
}

/** A column's first card, moved as little as it takes to show card `at` whole, and clamped. */
export function revealCard(
  top: number,
  at: number,
  cards: readonly TicketRecord[],
  room: number | undefined,
  titleWidth?: number,
): number {
  let next = top;
  if (at >= 0 && at < next) next = at;
  if (at >= 0 && at < cards.length && room !== undefined) {
    const shown = cardsFrom(cards, next, room, titleWidth) ?? 0;
    if (at >= next + shown) next = topEndingAt(cards, at, room, titleWidth);
  }
  return clampTop(next, cards, room, titleWidth);
}

/** Each column's first card shown, kept within its cards and `room`; the same map when none moves. */
export function clampTops(
  tops: ReadonlyMap<number, number>,
  columns: readonly StatusGroup[],
  room: number | undefined,
  titleWidth?: number,
): ReadonlyMap<number, number> {
  let next: Map<number, number> | undefined;
  for (const { status, tickets } of columns) {
    const top = tops.get(status.id) ?? 0;
    const clamped = clampTop(top, tickets, room, titleWidth);
    if (clamped === top) continue;
    next ??= new Map(tops);
    next.set(status.id, clamped);
  }
  return next ?? tops;
}

/** The lines a column has for its cards in `height` lines; undefined before it is laid out. */
export function cardRoom(height: number | undefined): number | undefined {
  return height === undefined || height <= COLUMN_CHROME ? undefined : height - COLUMN_CHROME;
}

const prefixSums = new WeakMap<
  readonly TicketRecord[],
  { readonly width: number | undefined; readonly sums: number[] }
>();

/** The lines of cards 0 to `at`, both included: what moves card `at` on screen when it changes. */
export function linesThrough(
  cards: readonly TicketRecord[],
  at: number,
  titleWidth?: number,
): number {
  if (at < 0 || cards.length === 0) return 0;
  const limit = Math.min(at, cards.length - 1);
  let entry = prefixSums.get(cards);
  if (entry === undefined || entry.width !== titleWidth) {
    entry = { width: titleWidth, sums: [] };
    prefixSums.set(cards, entry);
  }
  const { sums } = entry;
  let total = sums.length === 0 ? 0 : (sums[sums.length - 1] ?? 0);
  for (let each = sums.length; each <= limit; each++) {
    total += cardHeight(cards[each] as TicketRecord, titleWidth);
    sums.push(total);
  }
  return sums[limit] ?? 0;
}

/**
 * The line, counted from the top of the column's card area, where card `at` starts: 0 for a card
 * above the cards shown, and the last shown card's start for one below them.
 */
export function cardLine(
  cards: readonly TicketRecord[],
  top: number,
  at: number,
  room: number | undefined,
  titleWidth?: number,
): number {
  if (at < top) return 0;
  const shown = cardsFrom(cards, top, room, titleWidth);
  const last = Math.min(at, shown === undefined ? cards.length - 1 : top + shown - 1);
  let line = top > 0 ? 1 : 0;
  for (let each = top; each < last; each++) {
    line += cardHeight(cards[each] as TicketRecord, titleWidth);
  }
  return line;
}

/**
 * The card a move into a column lands on: of the cards shown from `top`, the one that covers
 * `line`, counted from the top of the column's card area, else the last shown; -1 when empty.
 */
export function cardAtLine(
  cards: readonly TicketRecord[],
  top: number,
  line: number,
  room: number | undefined,
  titleWidth?: number,
): number {
  if (cards.length === 0) return -1;
  const first = Math.min(top, cards.length - 1);
  const end = Math.min(
    cards.length,
    first + (cardsFrom(cards, first, room, titleWidth) ?? cards.length),
  );
  let start = first > 0 ? 1 : 0;
  for (let each = first; each < end; each++) {
    start += cardHeight(cards[each] as TicketRecord, titleWidth);
    if (line < start) return each;
  }
  return end - 1;
}
