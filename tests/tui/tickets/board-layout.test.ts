import { describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import {
  CARD_HEIGHT,
  cardAtLine,
  cardHeight,
  cardLine,
  cardRoom,
  cardsFrom,
  clampTop,
  linesThrough,
  revealCard,
} from "../../../src/tui/tickets/board-layout.ts";

function card(id: number, milestone: string | null): TicketRecord {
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
  };
}

/** Cards from a pattern: `m` has a milestone (5 lines), `-` has none (4 lines). */
function cards(pattern: string): TicketRecord[] {
  return [...pattern].map((each, index) => card(index + 1, each === "m" ? "Alpha" : null));
}

describe("a column's cards in lines", () => {
  test("a card with a milestone is one line taller", () => {
    expect(cardHeight(card(1, null))).toBe(CARD_HEIGHT);
    expect(cardHeight(card(1, "Alpha"))).toBe(CARD_HEIGHT + 1);
  });

  test("the room is the column's height less its border and header; none before layout", () => {
    expect(cardRoom(20)).toBe(17);
    expect(cardRoom(3)).toBeUndefined();
    expect(cardRoom(undefined)).toBeUndefined();
  });

  test("the cards shown from a top are those that fit whole, and at least one", () => {
    const column = cards("m-m-");
    expect(cardsFrom(column, 0, 9)).toBe(2);
    expect(cardsFrom(column, 0, 13)).toBe(2);
    expect(cardsFrom(column, 0, 14)).toBe(3);
    expect(cardsFrom(column, 1, 9)).toBe(2);
    expect(cardsFrom(column, 0, 2)).toBe(1);
    expect(cardsFrom(column, 0, undefined)).toBeUndefined();
    expect(cardsFrom([], 0, 10)).toBe(0);
  });

  test("the top is kept so that no blank space follows the last card", () => {
    const column = cards("mmmm--");
    // The last three cards take 5 + 4 + 4 lines.
    expect(clampTop(5, column, 13)).toBe(3);
    expect(clampTop(5, column, 12)).toBe(4);
    expect(clampTop(1, column, 13)).toBe(1);
    expect(clampTop(9, column, undefined)).toBe(5);
    expect(clampTop(3, [], 13)).toBe(0);
  });

  test("revealing a card moves the top as little as it takes to show it whole", () => {
    const column = cards("m-m-m-m-");
    expect(revealCard(0, 1, column, 9)).toBe(0);
    expect(revealCard(0, 2, column, 9)).toBe(1);
    expect(revealCard(0, 4, column, 9)).toBe(3);
    // Card 4 alone is 5 lines, so in 4 it shows as far as it can, at the top.
    expect(revealCard(0, 4, column, 4)).toBe(4);
    expect(revealCard(5, 2, column, 9)).toBe(2);
    expect(revealCard(0, 7, column, undefined)).toBe(0);
  });

  test("the lines through a card count it and every card above it", () => {
    const column = cards("m-m-");
    expect(linesThrough(column, 0)).toBe(5);
    expect(linesThrough(column, 2)).toBe(14);
    expect(linesThrough(column, -1)).toBe(0);
  });

  test("a card's line counts from the first card shown, kept to the cards shown", () => {
    const column = cards("m-m-m-");
    expect(cardLine(column, 1, 3, 13)).toBe(9);
    expect(cardLine(column, 1, 0, 13)).toBe(0);
    // Only cards 1 and 2 fit in 9 lines, so card 5 counts as the last shown.
    expect(cardLine(column, 1, 5, 9)).toBe(4);
    expect(cardLine(column, 0, 5, undefined)).toBe(23);
  });

  test("a move lands on the card shown that covers the line, else the last shown", () => {
    const column = cards("m-m-m-");
    expect(cardAtLine(column, 0, 0, 20)).toBe(0);
    expect(cardAtLine(column, 0, 4, 20)).toBe(0);
    expect(cardAtLine(column, 0, 5, 20)).toBe(1);
    expect(cardAtLine(column, 1, 4, 20)).toBe(2);
    expect(cardAtLine(column, 0, 30, 13)).toBe(1);
    expect(cardAtLine(column, 0, 30, undefined)).toBe(5);
    expect(cardAtLine([], 0, 3, 20)).toBe(-1);
  });
});
