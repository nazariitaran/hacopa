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
/** The lines of a card: a border, the id and the title, the tags and the assignee, a border. */
export const CARD_HEIGHT = 4;
/** The blank lines between two cards. */
export const CARD_GAP = 1;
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

/** Each column's first card shown, kept within its cards and `shown`; the same map when none moves. */
export function clampTops(
  tops: ReadonlyMap<number, number>,
  columns: readonly StatusGroup[],
  shown: number | undefined,
): ReadonlyMap<number, number> {
  let next: Map<number, number> | undefined;
  for (const { status, tickets } of columns) {
    const top = tops.get(status.id) ?? 0;
    const clamped = clampFirst(top, shown, tickets.length);
    if (clamped === top) continue;
    next ??= new Map(tops);
    next.set(status.id, clamped);
  }
  return next ?? tops;
}

/** The cards that fit whole in `height` lines of a column's cards; undefined before it is laid out. */
export function cardsTall(height: number | undefined): number | undefined {
  return height === undefined || height <= 0
    ? undefined
    : Math.max(1, Math.floor((height + CARD_GAP) / (CARD_HEIGHT + CARD_GAP)));
}

/**
 * The card a move into a column lands on: the one at the same height on screen as `slot`, the
 * cursor's place below the first card shown, else the column's last.
 */
export function landing(first: number, slot: number, count: number): number {
  return count === 0 ? -1 : Math.min(first + Math.max(0, slot), count - 1);
}
