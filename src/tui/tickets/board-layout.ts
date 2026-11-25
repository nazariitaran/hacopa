import type { StatusRecord } from "../../core/status.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { type StatusGroup, ticketsByStatus } from "../state/tickets.ts";

// The board's geometry, apart from React: its columns, where a ticket stands, and which columns and
// cards are on screen.

/** The least width of a column, in cells. */
export const COLUMN_MIN_WIDTH = 24;
/** The cells between two columns. */
export const COLUMN_GAP = 1;
/** The cells of the mark at each side that says columns are hidden there. */
export const SIDE_MARK = 1;
/**
 * The lines of a card with no milestone: a border, the id and the title, the tags and the assignee,
 * a border. Cards stack with no line between them.
 */
export const CARD_HEIGHT = 4;

/** A ticket's card: a milestone takes a line of its own. */
export function cardHeight(ticket: TicketRecord): number {
  return ticket.milestone === null ? CARD_HEIGHT : CARD_HEIGHT + 1;
}
/** The lines a column takes beside its cards: its top border, its header and its bottom border. */
export const COLUMN_CHROME = 3;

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
// has for its cards, undefined before it is laid out, when every card counts as shown.

/** How many whole cards from `top` fit in `room`; at least one while there is a card there. */
export function cardsFrom(
  cards: readonly TicketRecord[],
  top: number,
  room: number | undefined,
): number | undefined {
  if (room === undefined) return undefined;
  let used = 0;
  let count = 0;
  for (let at = top; at < cards.length; at++) {
    used += cardHeight(cards[at] as TicketRecord);
    if (used > room && count > 0) break;
    count++;
  }
  return count;
}

/** The first card of the cards from `top` that fit in `room` and end with card `last`. */
function topEndingAt(cards: readonly TicketRecord[], last: number, room: number): number {
  let used = cardHeight(cards[last] as TicketRecord);
  let top = last;
  while (top > 0) {
    used += cardHeight(cards[top - 1] as TicketRecord);
    if (used > room) break;
    top--;
  }
  return top;
}

/** A column's first card, kept so that no blank space follows its last. */
export function clampTop(top: number, cards: readonly TicketRecord[], room: number | undefined) {
  if (cards.length === 0) return 0;
  const most = room === undefined ? cards.length - 1 : topEndingAt(cards, cards.length - 1, room);
  return Math.max(0, Math.min(top, most));
}

/** A column's first card, moved as little as it takes to show card `at` whole, and clamped. */
export function revealCard(
  top: number,
  at: number,
  cards: readonly TicketRecord[],
  room: number | undefined,
): number {
  let next = top;
  if (at >= 0 && at < next) next = at;
  if (at >= 0 && at < cards.length && room !== undefined) {
    const shown = cardsFrom(cards, next, room) ?? 0;
    if (at >= next + shown) next = topEndingAt(cards, at, room);
  }
  return clampTop(next, cards, room);
}

/** Each column's first card shown, kept within its cards and `room`; the same map when none moves. */
export function clampTops(
  tops: ReadonlyMap<number, number>,
  columns: readonly StatusGroup[],
  room: number | undefined,
): ReadonlyMap<number, number> {
  let next: Map<number, number> | undefined;
  for (const { status, tickets } of columns) {
    const top = tops.get(status.id) ?? 0;
    const clamped = clampTop(top, tickets, room);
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

/** The lines of cards 0 to `at`, both included: what moves card `at` on screen when it changes. */
export function linesThrough(cards: readonly TicketRecord[], at: number): number {
  let lines = 0;
  for (let each = 0; each <= at && each < cards.length; each++) {
    lines += cardHeight(cards[each] as TicketRecord);
  }
  return lines;
}

/**
 * The line, counted from the first card shown, where card `at` starts: 0 for a card above the
 * cards shown, and the last shown card's start for one below them.
 */
export function cardLine(
  cards: readonly TicketRecord[],
  top: number,
  at: number,
  room: number | undefined,
): number {
  if (at < top) return 0;
  const shown = cardsFrom(cards, top, room);
  const last = Math.min(at, shown === undefined ? cards.length - 1 : top + shown - 1);
  let line = 0;
  for (let each = top; each < last; each++) line += cardHeight(cards[each] as TicketRecord);
  return line;
}

/**
 * The card a move into a column lands on: of the cards shown from `top`, the one that covers
 * `line`, counted from the first of them, else the last shown; -1 when the column has none.
 */
export function cardAtLine(
  cards: readonly TicketRecord[],
  top: number,
  line: number,
  room: number | undefined,
): number {
  if (cards.length === 0) return -1;
  const first = Math.min(top, cards.length - 1);
  const end = Math.min(cards.length, first + (cardsFrom(cards, first, room) ?? cards.length));
  let start = 0;
  for (let each = first; each < end; each++) {
    start += cardHeight(cards[each] as TicketRecord);
    if (line < start) return each;
  }
  return end - 1;
}
