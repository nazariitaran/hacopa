import { describe, expect, test } from "bun:test";
import type { StatusCategory, StatusRecord } from "../../../src/core/status.ts";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import {
  boardColumns,
  CARD_HEIGHT,
  cardAtLine,
  cardHeight,
  cardInnerWidth,
  cardLine,
  cardRoom,
  cardsFrom,
  clampTop,
  columnSlice,
  columnsShown,
  initialBoardCursor,
  linesThrough,
  revealCard,
  wrapCardTitle,
} from "../../../src/tui/tickets/board-layout.ts";

function card(
  id: number,
  milestone: string | null,
  extra: Partial<Pick<TicketRecord, "title" | "tags" | "assignee" | "status" | "category">> = {},
): TicketRecord {
  return {
    id,
    title: `Ticket ${id}`,
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone,
    dependsOn: [],
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    etag: "aaaaaa",
    ...extra,
  };
}

/** Cards from a pattern: `m` has a milestone (4 lines), `-` has none (3 lines). */
function cards(pattern: string): TicketRecord[] {
  return [...pattern].map((each, index) => card(index + 1, each === "m" ? "Alpha" : null));
}

const STATUSES: readonly StatusRecord[] = [
  ["To do", "unstarted"],
  ["In progress", "started"],
  ["Done", "complete"],
].map(([name, category], position) => ({
  id: position + 1,
  name: name ?? "",
  category: category as StatusCategory,
  position,
  isStarting: name === "To do",
  isFixed: false,
}));

describe("a column's cards in lines", () => {
  test("a card drops empty rows and grows for tags/assignee, milestone and wrapped titles", () => {
    expect(cardHeight(card(1, null))).toBe(CARD_HEIGHT);
    expect(cardHeight(card(1, "Alpha"))).toBe(CARD_HEIGHT + 1);
    expect(cardHeight(card(1, null, { tags: ["ui"] }))).toBe(CARD_HEIGHT + 1);
    expect(cardHeight(card(1, null, { assignee: "ada" }))).toBe(CARD_HEIGHT + 1);
    expect(cardHeight(card(1, "Alpha", { tags: ["ui"], assignee: "ada" }))).toBe(CARD_HEIGHT + 2);
    expect(
      cardHeight(
        card(1, "Alpha", {
          title: "Draw the board as cards in bordered panels",
          tags: ["ui"],
        }),
        19,
      ),
    ).toBe(CARD_HEIGHT + 3);
  });

  test("wrapCardTitle keeps short titles on one line and wraps long ones to two", () => {
    expect(wrapCardTitle("#1", "Fix the parser", 19)).toEqual(["Fix the parser"]);
    expect(wrapCardTitle("#2", "Draw the board as cards in bordered panels", 19)).toEqual([
      "Draw the board",
      "as cards in border…",
    ]);
    expect(wrapCardTitle("#2", "Draw the board as cards in bordered panels", 32)).toEqual([
      "Draw the board as cards in",
      "bordered panels",
    ]);
    expect(wrapCardTitle("#9", "Supercalifragilisticexpialidocious", 12)).toEqual([
      "Supercali",
      "fragilistic…",
    ]);
    expect(cardInnerWidth(77, 3, false)).toBe(19);
    expect(cardInnerWidth(117, 3, false)).toBe(32);
  });

  test("initialBoardCursor opens on the first card of the first non-complete column", () => {
    const tickets = [
      card(1, null, { status: "Done", category: "complete" }),
      card(2, null, { status: "In progress", category: "started" }),
      card(3, null, { status: "To do", category: "unstarted" }),
    ];
    expect(initialBoardCursor(boardColumns(tickets, STATUSES))).toEqual({
      column: 0,
      card: 0,
      id: 3,
    });

    const noTodo = tickets.filter((ticket) => ticket.status !== "To do");
    expect(initialBoardCursor(boardColumns(noTodo, STATUSES))).toEqual({
      column: 1,
      card: 0,
      id: 2,
    });

    const onlyDone = tickets.filter((ticket) => ticket.status === "Done");
    expect(initialBoardCursor(boardColumns(onlyDone, STATUSES))).toEqual({
      column: 2,
      card: 0,
      id: 1,
    });

    expect(initialBoardCursor(boardColumns([], STATUSES))).toEqual({
      column: 0,
      card: -1,
      id: null,
    });
  });

  test("the room is the column's height less its border and header; none before layout", () => {
    expect(cardRoom(20)).toBe(17);
    expect(cardRoom(3)).toBeUndefined();
    expect(cardRoom(undefined)).toBeUndefined();
  });

  test("the cards shown from a top fit whole alongside above/below cues, and at least one", () => {
    // Heights: 4, 3, 4, 3 (total 14).
    const column = cards("m-m-");
    // All 4 fit in 14 -> no overflow cues.
    expect(columnSlice(column, 0, 14)).toEqual({ count: 4, above: 0, below: 0 });
    // In 13: not all fit -> 1 row for below cue -> budget 12 -> 4+3+4 = 11 (3 cards, 1 below).
    expect(columnSlice(column, 0, 13)).toEqual({ count: 3, above: 0, below: 1 });
    // In 8: 1 row for below cue -> budget 7 -> 4+3 = 7 (2 cards, 2 below).
    expect(columnSlice(column, 0, 8)).toEqual({ count: 2, above: 0, below: 2 });
    // From top=1 in 11: 1 row for above cue, remaining 3+4+3 = 10 <= 10 -> all 3 fit, 0 below.
    expect(columnSlice(column, 1, 11)).toEqual({ count: 3, above: 1, below: 0 });
    // From top=1 in 9: above + below cues -> budget 7 -> 3+4 = 7 (2 cards, 1 above, 1 below).
    expect(columnSlice(column, 1, 9)).toEqual({ count: 2, above: 1, below: 1 });
    expect(cardsFrom(column, 0, 2)).toBe(1);
    expect(cardsFrom(column, 0, undefined)).toBeUndefined();
    expect(cardsFrom([], 0, 10)).toBe(0);
  });

  test("the top is kept so that no blank space follows the last card", () => {
    // Heights: 4, 4, 4, 4, 3, 3.
    const column = cards("mmmm--");
    // Last 3 cards take 4 + 3 + 3 = 10, plus 1 above cue = 11.
    expect(clampTop(5, column, 11)).toBe(3);
    expect(clampTop(5, column, 10)).toBe(4);
    expect(clampTop(1, column, 11)).toBe(1);
    expect(clampTop(9, column, undefined)).toBe(5);
    expect(clampTop(3, [], 11)).toBe(0);
  });

  test("revealing a card moves the top as little as it takes to show it whole", () => {
    // Heights: 4, 3, 4, 3, 4, 3, 4, 3.
    const column = cards("m-m-m-m-");
    // In room 9: from 0 with below cue (budget 8), cards 0 (4) + 1 (3) = 7 fit.
    expect(revealCard(0, 1, column, 9)).toBe(0);
    // Card 2 needs top=1 (above + below -> budget 7 -> cards 1 (3) + 2 (4) = 7).
    expect(revealCard(0, 2, column, 9)).toBe(1);
    // Card 4 needs top=3 (above + below -> budget 7 -> cards 3 (3) + 4 (4) = 7).
    expect(revealCard(0, 4, column, 9)).toBe(3);
    // Card 4 alone is 4 lines, so in room 4 it shows at the top.
    expect(revealCard(0, 4, column, 4)).toBe(4);
    expect(revealCard(5, 2, column, 9)).toBe(2);
    expect(revealCard(0, 7, column, undefined)).toBe(0);
  });

  test("the lines through a card count it and every card above it", () => {
    const column = cards("m-m-");
    expect(linesThrough(column, 0)).toBe(4);
    expect(linesThrough(column, 2)).toBe(11);
    expect(linesThrough(column, -1)).toBe(0);
  });

  test("a card's line counts from the top of the card area, accounting for an above cue", () => {
    // Heights: 4, 3, 4, 3, 4, 3.
    const column = cards("m-m-m-");
    // From top=1 in room 12 (above + below -> budget 10 -> cards 1(3)+2(4)+3(3) = 10 fit):
    // above cue takes line 0, card 1 at 1, card 2 at 4, card 3 at 8.
    expect(cardLine(column, 1, 3, 12)).toBe(8);
    expect(cardLine(column, 1, 0, 12)).toBe(0);
    // In room 9 (above + below -> budget 7 -> cards 1(3)+2(4) fit), card 5 clamps to card 2 at line 4.
    expect(cardLine(column, 1, 5, 9)).toBe(4);
    expect(cardLine(column, 0, 5, undefined)).toBe(18);
  });

  test("a move lands on the card shown that covers the line, else the last shown", () => {
    const column = cards("m-m-m-");
    expect(cardAtLine(column, 0, 0, 22)).toBe(0);
    expect(cardAtLine(column, 0, 3, 22)).toBe(0);
    expect(cardAtLine(column, 0, 4, 22)).toBe(1);
    // From top=1: above cue is line 0, card 1 is lines 1..3, card 2 starts at line 4.
    expect(cardAtLine(column, 1, 4, 22)).toBe(2);
    expect(cardAtLine(column, 0, 30, 10)).toBe(1);
    expect(cardAtLine(column, 0, 30, undefined)).toBe(5);
    expect(cardAtLine([], 0, 3, 20)).toBe(-1);
  });
});

describe("the columns a board shows", () => {
  test("every column shows from the width that holds them all, 24 cells each, a cell apart", () => {
    expect(columnsShown(74, 3)).toBe(3);
    expect(columnsShown(73, 3)).toBe(2);
    expect(columnsShown(99, 4)).toBe(4);
    expect(columnsShown(98, 4)).toBe(3);
  });

  test("past that, as many as fit between the side marks, and never none", () => {
    expect(columnsShown(53, 4)).toBe(2);
    expect(columnsShown(52, 4)).toBe(1);
    expect(columnsShown(10, 4)).toBe(1);
  });
});
