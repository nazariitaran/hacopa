import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { rgbToHex, TextAttributes } from "@opentui/core";
import { act } from "react";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import { createTicket, deleteTicket, moveTicket } from "../../../src/service/tickets.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { BoardView } from "../../../src/tui/tickets/board-view.tsx";
import { shownTicket } from "../../../src/tui/tickets/shown.ts";
import { TICKET_VIEW_DEFINITIONS, TicketsPageOf } from "../../../src/tui/tickets/tickets-page.tsx";
import type { TicketViewProps } from "../../../src/tui/tickets/view.ts";
import { type Mounted, mountPerTest, step, wheelBurst } from "../render.ts";
import { boxRows, helpBoxRows } from "../shell/command-lists.tsx";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import {
  charAt,
  columnOf,
  lines,
  lineWith,
  rowOf,
  strayColours,
  thumbOf,
} from "../widgets/helpers.tsx";
import {
  BOARD_STATUSES,
  boardCursor,
  cliRankOrder,
  columnsOf,
  heading,
  mountTickets,
  parkedCell,
  rankOrder,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
  WONT_DO,
} from "./helpers.tsx";

const mount = mountPerTest();

const HOME = "\x1b[H";
const END = "\x1b[F";
const PAGE_UP = "\x1b[5~";
const PAGE_DOWN = "\x1b[6~";
afterEach(closeHandles);

/**
 * Resizes the terminal as the app sees it: React draws for the new size before the next layout,
 * which then reports the board's new size, and a frame follows.
 */
async function resize(setup: Mounted, width: number, height: number): Promise<string> {
  await act(async () => setup.resize(width, height));
  await act(async () => setup.renderOnce());
  return step(setup);
}

/** The header row of the board: the one that holds the status's column. */
function headerLine(frame: string, name: string): string {
  return lineWith(frame, ` ${heading(name)} `);
}

/** Turns the wheel over the first row below a column's header, `times` times. */
async function wheel(
  setup: Mounted,
  status: string,
  direction: "up" | "down" | "left" | "right",
  times = 1,
): Promise<string> {
  let frame = setup.captureCharFrame();
  for (let turn = 0; turn < times; turn++) {
    const x = columnOf(headerLine(frame, status), heading(status));
    const y = rowOf(frame, ` ${heading(status)} `) + 1;
    frame = await step(setup, () => setup.mockMouse.scroll(x, y, direction));
  }
  return frame;
}

/** The name of the column, of `names`, whose panel holds the display column `at`. */
function columnAt(frame: string, names: readonly string[], at: number): string | undefined {
  const header = headerLine(frame, names[0] ?? "");
  const starts = names.map((name) => columnOf(header, heading(name)));
  return names.findLast((_, index) => (starts[index] ?? Infinity) - 4 <= at);
}

/** A cell of the frame, with its colours and whether it is bold. */
function cellAt(setup: Mounted, row: number, column: number) {
  const cells: { char: string; fg: string; bg: string; bold: boolean }[] = [];
  for (const span of setup.captureSpans().lines[row]?.spans ?? []) {
    const bold = (span.attributes & TextAttributes.BOLD) !== 0;
    for (const char of span.text) {
      cells.push({ char, fg: rgbToHex(span.fg), bg: rgbToHex(span.bg), bold });
    }
  }
  return cells[column];
}

/**
 * How a card is drawn: its border's colour, the same at its top and bottom left corners, and the
 * background behind its id.
 */
function cardLook(setup: Mounted, id: number) {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, `#${id} `);
  const at = columnOf(lineWith(frame, `#${id} `), `#${id} `);
  const top = cellAt(setup, row - 1, at - 2);
  let bottomRow = row + 1;
  while (cellAt(setup, bottomRow, at - 2)?.char === "│") bottomRow++;
  const bottom = cellAt(setup, bottomRow, at - 2);
  expect([top?.char, bottom?.char]).toEqual(["┌", "└"]);
  expect(bottom?.fg).toBe(top?.fg);
  return { border: top?.fg, background: cellAt(setup, row, at)?.bg, bottomRow };
}

/** The colour of a column panel's top-left corner. */
function columnBorder(setup: Mounted, name: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, ` ${heading(name)} `);
  const corner = cellAt(setup, row - 1, columnOf(headerLine(frame, name), heading(name)) - 4);
  expect(corner?.char).toBe("┌");
  return corner?.fg;
}

/** The cell of a column's scrollbar on its first card row: the last before the panel's right border. */
function barCell(frame: string, name: string): { x: number; y: number } {
  const header = headerLine(frame, name);
  const left = columnOf(header, heading(name)) - 4;
  return { x: columnOf(header, "│", left + 1) - 1, y: rowOf(frame, ` ${heading(name)} `) + 1 };
}

/** A column's scrollbar column, as drawn from its first card row down to the panel's bottom border. */
function barOf(frame: string, name: string): string {
  const all = lines(frame);
  const { x, y } = barCell(frame, name);
  let cells = "";
  for (let row = y; charAt(all[row] ?? "", x + 1) === "│"; row++)
    cells += charAt(all[row] ?? "", x);
  return cells;
}

/** The rows of the board, from its first panel's top border to its last's bottom one. */
function boardRows(frame: string): string[] {
  const all = lines(frame);
  const top = all.findIndex((line) => line.includes("┌"));
  const bottom = all.findLastIndex((line) => line.includes("┘"));
  return all.slice(top, bottom + 1);
}

/**
 * The lines inside the border of the card with the id, from its title row down, as drawn (its
 * padding kept).
 */
function cardLines(frame: string, id: number): string[] {
  const all = lines(frame);
  const row = rowOf(frame, `#${id} `);
  const left = columnOf(all[row] ?? "", `#${id} `) - 2;
  const right = columnOf(all[row] ?? "", "│", left + 1);
  const out: string[] = [];
  for (let at = row; charAt(all[at] ?? "", left) === "│"; at++) {
    out.push([...(all[at] ?? "")].slice(left + 1, right).join(""));
  }
  return out;
}

/** The default statuses but Backlog, and Won't do after them, for a board of four columns. */
const FOUR = [...BOARD_STATUSES, WONT_DO.name];

/** `count` tickets given the four columns' statuses in turn. */
function fourColumns(count: number) {
  return ticketsProject(spread(count, FOUR), [WONT_DO]);
}

/** Writes a ticket's title straight into the database, as a tool other than hacopa could. */
function writeTitle(loaded: LoadedApp, id: number, title: string): void {
  const db = new Database(loaded.fixture.databasePath);
  try {
    db.run("UPDATE ticket SET title = ? WHERE id = ?", [title, id]);
  } finally {
    db.close();
  }
}

/** What the board's `onOpen` opened, in order. */
const opened: number[] = [];

/** The board, with `onOpen` recording what it opened. */
function RecordingBoard(props: TicketViewProps) {
  return <BoardView {...props} onOpen={(id) => opened.push(id)} />;
}

const RECORDING_VIEWS = {
  ...TICKET_VIEW_DEFINITIONS,
  board: { label: "Board", View: RecordingBoard },
};

/** The app's screens, the board recording what it opened. */
const RECORDING_SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => <TicketsPageOf views={RECORDING_VIEWS} /> },
};

/** Two columns of the default statuses with three cards and one: the board the captures show. */
const SAMPLE = [
  { title: "Fix the parser", status: "To do", tags: ["cli", "bug"], assignee: "ada" },
  { title: "Draw the board as cards in bordered panels", status: "To do", tags: ["tui"] },
  { title: "Plain", status: "To do", description: "Never on the card" },
  { title: "Started", status: "In progress", assignee: "grace" },
];

describe("the board's columns", () => {
  test("a project with 5 tickets: each is in its status's column, in rank order", async () => {
    const loaded = await ticketsProject([
      { title: "First", status: "To do" },
      // A tag that is a number reads as no id.
      { title: "Second", status: "In progress", tags: ["1", "4"] },
      { title: "Third", status: "To do" },
      { title: "Fourth", status: "Done" },
      { title: "Fifth", status: "To do" },
    ]);
    const { app, handle, ids } = loaded;
    const [first, second, third, fourth, fifth] = ids as [number, number, number, number, number];
    // Rank order is not id order: the fifth goes first, the third after it.
    await moveTicket(handle, fifth, "top");
    await moveTicket(handle, third, { after: fifth });
    await app.actions.refresh();
    expect(rankOrder(app)).toEqual([fifth, third, first, second, fourth]);

    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([[fifth, third, first], [second], [fourth]]);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("no Backlog column, and the board lists no backlog ticket", async () => {
    const loaded = await ticketsProject(spread(5, ["Backlog", ...BOARD_STATUSES]));
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    expect(headerLine(frame, "To do")).not.toContain(heading("Backlog"));
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([[2], [3], [4]]);
    expect(frame).not.toContain("#1 ");
    expect(frame).not.toContain("#5 ");
  });

  test("each header has the icon and the status name as written, bold, in the category colour, and the count at the right", async () => {
    const loaded = await ticketsProject(spread(7, BOARD_STATUSES));
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const header = headerLine(frame, "To do");
    expect(header).toMatch(/│ ○ To do +3 │ │ ◐ In progress +2 │ │ ● Done +2 │/);
    const row = rowOf(frame, " To do ");
    const at = (text: string, before = 0) => cellAt(setup, row, columnOf(header, text) - before);
    expect([at("To do", 2)?.fg, at("To do")?.fg]).toEqual([
      HACOPA.colours.statusUnstarted,
      HACOPA.colours.statusUnstarted,
    ]);
    expect(at("To do")?.bold).toBe(true);
    expect(at("In progress")).toMatchObject({ fg: HACOPA.colours.statusStarted, bold: true });
    expect(at("Done")?.fg).toBe(HACOPA.colours.statusComplete);
    expect(at("3")).toMatchObject({ fg: HACOPA.colours.mutedText, bold: false });
  });

  test("every colour is a token of the theme, dark and light, sideways, with an empty column and without focus", async () => {
    for (const theme of [HACOPA, LIGHT]) {
      const loaded = await ticketsProject([
        { title: "Tagged", status: "To do", tags: ["cli"], assignee: "ada" },
        { title: "Started", status: "In progress" },
      ]);
      setUserSetting(loaded.fixture.env, "theme", theme.name);
      await loaded.app.actions.refresh();
      const { arrow, press, setup } = await mountTickets(mount, loaded, { width: 60 });
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
      await arrow("right");
      await arrow("right");
      expect(parkedCell(setup, theme)).not.toBeNull();
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
      await arrow("left");
      await press("s");
      expect(boardCursor(setup, theme)).toBe(2);
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
    }
  });

  test("a card holds the id and wrapped title, then tags and assignee when set, and no description", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#1 Fix the parser");
    expect(lines(frame)[row + 1]).toMatch(/│ #bug #cli +@ada │/);
    const secondRow = rowOf(frame, "#2 Draw the board as cards in");
    expect(lines(frame)[secondRow + 1]).toMatch(/│ bordered panels +│/);
    expect(frame).not.toContain("Never on the card");
  });

  test("cards drop empty rows and grow when a title wraps, stacked with no row between", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const rows = [1, 2, 3].map((id) => rowOf(frame, `#${id} `));
    // #1 is 4 rows (1 title + meta), #2 is 5 rows (2 title + meta), #3 is 3 rows (1 title, no meta).
    expect(rows).toEqual([rows[0] ?? 0, (rows[0] ?? 0) + 4, (rows[0] ?? 0) + 9]);
    // One card's bottom border sits right above the next one's top border.
    expect(lines(frame)[(rows[1] ?? 0) - 2]).toMatch(/^ │└─+┘│ │/);
    expect(lines(frame)[(rows[1] ?? 0) - 1]).toMatch(/^ │┌─+┐│ │/);
    // The third card has neither tags nor assignee: its bottom border sits directly below its title.
    expect(lines(frame)[(rows[2] ?? 0) + 1]).toMatch(/^ │└─+┘│ │/);
  });

  test("the title is bold and the id is not; tags are in the accent colour, the assignee in focus", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#1 Fix the parser");
    const line = lines(frame)[row] ?? "";
    expect(cellAt(setup, row, columnOf(line, "#1"))).toMatchObject({
      fg: HACOPA.colours.mutedText,
      bold: false,
    });
    for (const at of [0, 4, 13]) {
      expect(cellAt(setup, row, columnOf(line, "Fix the parser") + at)).toMatchObject({
        fg: HACOPA.colours.text,
        bold: true,
      });
    }
    const below = lines(frame)[row + 1] ?? "";
    for (const text of ["#bug", "#cli"]) {
      expect(cellAt(setup, row + 1, columnOf(below, text))?.fg).toBe(HACOPA.colours.accent);
    }
    expect(cellAt(setup, row + 1, columnOf(below, "@ada"))?.fg).toBe(HACOPA.colours.focus);
    expect(HACOPA.colours.accent).not.toBe(HACOPA.colours.focus);
  });

  test("the cursor's card is tinted with a focus border, its column's border is focus, the rest border", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("down");
    const { colours } = HACOPA;
    // Its whole border is focus, though the cards above and below touch it.
    const look = cardLook(setup, 2);
    expect({ border: look.border, background: look.background }).toEqual({
      border: colours.focus,
      background: colours.selection,
    });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#2 ");
    const from = columnOf(lineWith(frame, "#2 "), "#2 ") - 2;
    for (const edge of [row - 1, look.bottomRow]) {
      const width = (lines(frame)[edge]?.slice(from).split("│")[0] ?? "").length;
      const cells = Array.from({ length: width }, (_, at) => cellAt(setup, edge, from + at)?.fg);
      expect(new Set(cells)).toEqual(new Set([colours.focus]));
    }
    for (const id of [1, 3, 4]) {
      const other = cardLook(setup, id);
      expect({ border: other.border, background: other.background }).toEqual({
        border: colours.border,
        background: colours.background,
      });
    }
    expect(BOARD_STATUSES.map((name) => columnBorder(setup, name))).toEqual([
      colours.focus,
      colours.border,
      colours.border,
    ]);
    await arrow("right");
    expect(columnBorder(setup, "To do")).toBe(colours.border);
    expect(columnBorder(setup, "In progress")).toBe(colours.focus);
  });

  test("without focus the cursor's card is on surface with a muted border, and every column has border", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { arrow, press, setup } = await mountTickets(mount, loaded, { width: 120, height: 40 });
    await arrow("down");
    // The status picker takes focus over the board, which stays drawn around it.
    await press("s");
    const { colours } = HACOPA;
    expect(cardLook(setup, 2)).toMatchObject({
      border: colours.mutedText,
      background: colours.surface,
    });
    expect(cardLook(setup, 1)).toMatchObject({
      border: colours.border,
      background: colours.background,
    });
    expect(columnBorder(setup, "To do")).toBe(colours.border);
  });

  test("an empty column says so inside its panel", async () => {
    const loaded = await ticketsProject([{ title: "Only", status: "To do" }]);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const below = lines(frame)[rowOf(frame, " To do ") + 1] ?? "";
    expect(below.match(/│ No tickets +│/g)).toHaveLength(2);
  });

  test("a title holding an escape sequence draws as plain characters", async () => {
    const loaded = await ticketsProject([{ title: "Plain", status: "To do" }]);
    const { setup, refresh } = await mountTickets(mount, loaded, { width: 120 });
    writeTitle(loaded, loaded.ids[0] ?? -1, "a \x1b[31mred\x1b[0m word\x1b]52;c;aGk=\x07!");
    const frame = await refresh();
    expect(frame).toContain("#1 a red word!");
    expect(frame).not.toContain("\x1b");
    const spans = setup.captureSpans().lines[rowOf(frame, "a red word")]?.spans ?? [];
    const red = spans.find((span) => span.text.includes("red"));
    expect(red?.text).toContain("a red word!");
  });

  test.each([80, 120])(
    "at %i columns each status is a panel of its cards, across the width",
    async (width) => {
      const loaded = await ticketsProject(SAMPLE);
      const { arrow, setup } = await mountTickets(mount, loaded, { width, height: 24 });
      await arrow("down");
      expect(boardCursor(setup)).toBe(2);
      const frame = setup.captureCharFrame();
      expect(columnsOf(frame, ["To do", "In progress", "Done"])).toEqual([[1, 2, 3], [4], []]);
      expect(lineWith(frame, "○ To do")).toMatch(/│ ○ To do +3 │/);
      expect(lineWith(frame, "◐ In progress")).toMatch(/│ ◐ In progress +1 │/);
      expect(lineWith(frame, "● Done")).toMatch(/│ ● Done +0 │ *$/);
      expect(lineWith(frame, "No tickets")).toMatch(/│ No tickets +│$/);

      // Tags in order on the left, the assignee against the card's right edge.
      const first = cardLines(frame, 1);
      expect(first.map((line) => line.trim())).toEqual(["#1 Fix the parser", expect.any(String)]);
      expect(first[1]).toMatch(/^ #bug #cli +@ada $/);
      expect(cardLines(frame, 4)[1]).toMatch(/^ +@grace $/);
      // A long title takes two lines at most, cut with … where it is longer still.
      const [line1 = "", line2 = "", tags, ...rest] = cardLines(frame, 2).map((line) =>
        line.trim(),
      );
      expect([tags, rest]).toEqual(["#tui", []]);
      const title = "#2 Draw the board as cards in bordered panels";
      expect(title.startsWith(`${line1} ${line2.replace(/…$/, "")}`)).toBe(true);
      expect(line2.endsWith("…")).toBe(`${line1} ${line2}` !== title);
      // A description is never on a card.
      expect(cardLines(frame, 3).map((line) => line.trim())).toEqual(["#3 Plain"]);
      expect(frame).not.toContain("Never on the card");

      // Three panels as wide as each other within a cell, filling the width, ending on one row.
      const rows = boardRows(frame);
      const panels = [...(rows[0] ?? "").matchAll(/┌─+┐/g)].map((match) => match[0].length);
      expect(panels).toHaveLength(3);
      expect(Math.max(...panels) - Math.min(...panels)).toBeLessThanOrEqual(1);
      expect(Bun.stringWidth(rows[0] ?? "")).toBeGreaterThanOrEqual(width - 2);
      expect(rows.at(-1)?.match(/└─+┘/g)).toHaveLength(3);
    },
  );
});
describe("the board's cursor", () => {
  test("up and down move within a column, left and right between columns", async () => {
    const loaded = await fourColumns(8);
    const { app } = loaded;
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(boardCursor(setup)).toBe(1);
    expect(selectedId(app)).toBeNull();

    await arrow("down");
    expect(boardCursor(setup)).toBe(5);
    expect(selectedId(app)).toBe(5);
    await arrow("down");
    expect(selectedId(app)).toBe(5);
    // The card at the same height in the next column.
    await arrow("right");
    expect(boardCursor(setup)).toBe(6);
    await arrow("up");
    expect(boardCursor(setup)).toBe(2);
    await arrow("right");
    expect(boardCursor(setup)).toBe(3);
    await arrow("right");
    expect(boardCursor(setup)).toBe(4);
    await arrow("right");
    expect(selectedId(app)).toBe(4);
    await arrow("left");
    expect(boardCursor(setup)).toBe(3);
  });

  test("moving into a shorter column lands on its last card", async () => {
    const loaded = await ticketsProject([
      { title: "A", status: "To do" },
      { title: "B", status: "To do" },
      { title: "C", status: "To do" },
      { title: "D", status: "In progress" },
    ]);
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("down");
    await arrow("down");
    await arrow("right");
    expect(boardCursor(setup)).toBe(4);
  });

  test("pageup, pagedown, home and end move within the column", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    const ids = loaded.ids;
    const frame = await press(END);
    expect(boardCursor(setup)).toBe(ids.at(-1) ?? -1);
    expect(frame).not.toContain("#1 Ticket 1 ");
    await press(HOME);
    expect(boardCursor(setup)).toBe(ids[0] ?? -1);
    const firstPage = (columnsOf(setup.captureCharFrame(), ["To do"])[0] ?? []).length;
    expect(firstPage).toBe(7);
    await press(PAGE_DOWN);
    expect(ids.indexOf(boardCursor(setup) ?? -1)).toBe(7);
    await press(PAGE_DOWN);
    expect(ids.indexOf(boardCursor(setup) ?? -1)).toBe(14);
    await press(PAGE_UP);
    expect(ids.indexOf(boardCursor(setup) ?? -1)).toBe(7);
    await press(PAGE_UP);
    expect(boardCursor(setup)).toBe(ids[0] ?? -1);
  });

  test("an empty column holds the cursor, shows no card under it and reports none", async () => {
    const loaded = await ticketsProject([
      { title: "A", status: "To do" },
      { title: "B", status: "Done" },
    ]);
    const { app } = loaded;
    const { app: drawn, arrow, enter, setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(shownTicket(drawn)).toBe(1);
    const frame = await arrow("right");
    expect(boardCursor(setup)).toBeNull();
    const parked = parkedCell(setup);
    expect(columnAt(frame, BOARD_STATUSES, parked?.column ?? -1)).toBe("In progress");
    expect(parked?.row).toBe(rowOf(frame, " To do ") + 1);
    expect(shownTicket(drawn)).toBeUndefined();
    expect(selectedId(app)).toBeNull();
    // Nothing to open.
    await enter();
    expect(app.getState().notice).toBeNull();
    await arrow("right");
    expect(boardCursor(setup)).toBe(2);
    expect(shownTicket(drawn)).toBe(2);
    // Back across the empty column to the first.
    await arrow("left");
    expect(parkedCell(setup)).not.toBeNull();
    await arrow("left");
    expect(boardCursor(setup)).toBe(1);
    expect(parkedCell(setup)).toBeNull();
  });

  test("with every ticket in the backlog the cursor rests on the first column", async () => {
    const loaded = await ticketsProject([{ title: "Later", status: "Backlog" }]);
    const { app: drawn, setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    expect(columnAt(frame, BOARD_STATUSES, parkedCell(setup)?.column ?? -1)).toBe("To do");
    expect(shownTicket(drawn)).toBeUndefined();
  });

  test("the cursor starts on the selected ticket", async () => {
    const loaded = await fourColumns(8);
    loaded.app.actions.selectTicket(7);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(boardCursor(setup)).toBe(7);
  });

  test("opens on the first card of the first non-complete column even when #1 is Done", async () => {
    const loaded = await ticketsProject([
      { title: "Already done", status: "Done" },
      { title: "Second done", status: "Done" },
      { title: "Work in hand", status: "To do" },
      { title: "Running", status: "In progress" },
    ]);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(boardCursor(setup)).toBe(3);

    const noTodo = await ticketsProject([
      { title: "Already done", status: "Done" },
      { title: "Running", status: "In progress" },
    ]);
    const mountedNoTodo = await mountTickets(mount, noTodo, { width: 120 });
    expect(boardCursor(mountedNoTodo.setup)).toBe(2);
  });
});

describe("the board with the mouse", () => {
  test("a click selects a card, and a second click opens it", async () => {
    const loaded = await ticketsProject(spread(4, BOARD_STATUSES));
    const { app } = loaded;
    opened.length = 0;
    const { click, setup } = await mountTickets(mount, loaded, {
      width: 120,
      screens: RECORDING_SCREENS,
    });
    await click("#3 Ticket 3");
    expect(selectedId(app)).toBe(3);
    expect(boardCursor(setup)).toBe(3);
    expect(opened).toEqual([]);
    await click("#3 Ticket 3");
    expect(opened).toEqual([3]);
    // A click on another card selects it; a click on the first again selects it back.
    await click("#2 Ticket 2");
    expect(selectedId(app)).toBe(2);
    expect(opened).toEqual([3]);
  });

  test("a click on a card's border selects that card, not the one it touches", async () => {
    const loaded = await ticketsProject(spread(3, ["To do"]));
    const { app } = loaded;
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const x = columnOf(lineWith(frame, "#1 "), "#1 ");
    const row = rowOf(frame, "#1 ");
    // Each card's bottom border (plain cards are 3 rows), and the next card's top border below it.
    const clicks = [
      { row: row + 1, selects: 1 },
      { row: row + 2, selects: 2 },
      { row: row + 5, selects: 3 },
      { row: row + 4, selects: 2 },
    ];
    for (const click of clicks) {
      await step(setup, () => setup.mockMouse.click(x, click.row));
      expect({ row: click.row, selected: selectedId(app) }).toEqual({
        row: click.row,
        selected: click.selects,
      });
    }
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("in the app, a second click on a card opens its detail", async () => {
    const loaded = await ticketsProject(spread(4, BOARD_STATUSES));
    const { app, click } = await mountTickets(mount, loaded, { width: 120 });
    await click("#3 Ticket 3");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    await click("#3 Ticket 3");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets", "ticket"]);
  });

  test("the wheel scrolls the column under it and leaves the cursor", async () => {
    const loaded = await ticketsProject([
      ...spread(30, ["To do"]),
      { title: "Other", status: "In progress" },
    ]);
    const { app } = loaded;
    const { app: drawn, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    const before = setup.captureCharFrame();
    const x = columnOf(headerLine(before, "To do"), "To do");
    const y = rowOf(before, " To do ") + 2;
    const frame = await wheelBurst(setup, x, y, "down", 3);
    expect(boardCursor(setup)).toBeNull();
    expect(columnsOf(frame, ["To do"])[0]?.[0]).toBe(4);
    expect(selectedId(app)).toBeNull();
    expect(shownTicket(drawn)).toBe(1);
    expect(frame).toContain("#31 Other");
  });

  test("a click on an empty column puts the cursor there", async () => {
    const loaded = await ticketsProject([{ title: "A", status: "To do" }]);
    const { app: drawn, click, setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = await click(heading("Done"));
    expect(boardCursor(setup)).toBeNull();
    expect(columnAt(frame, BOARD_STATUSES, parkedCell(setup)?.column ?? -1)).toBe("Done");
    expect(shownTicket(drawn)).toBeUndefined();
  });
});

describe("the board when the columns do not fit", () => {
  test("at 60 columns wide with 4 statuses, moving right keeps the selected column in the frame", async () => {
    const loaded = await fourColumns(8);
    const { app } = loaded;
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 60 });
    const first = setup.captureCharFrame();
    expect(first).toContain(" To do ");
    expect(first).not.toContain("Won't do");
    expect(headerLine(first, "To do")).toMatch(/│ »$/);

    const statuses = [...FOUR];
    for (const [step, status] of statuses.entries()) {
      const frame = step === 0 ? first : await arrow("right");
      const cursor = boardCursor(setup);
      const selected = app.getState().project?.tickets.find((ticket) => ticket.id === cursor);
      expect(selected?.status).toBe(status);
      expect(headerLine(frame, status)).toContain(heading(status));
      // The cursor's card sits under its status's header.
      const [ids] = columnsOf(frame, [status]);
      expect(ids).toContain(cursor ?? -1);
    }
    const last = setup.captureCharFrame();
    expect(last).not.toContain(" To do ");
    expect(headerLine(last, "Won't do")).toMatch(/^ « │/);

    for (const status of [...statuses].reverse().slice(1)) {
      const frame = await arrow("left");
      expect(headerLine(frame, status)).toContain(heading(status));
    }
  });
});

describe("the board after a refresh", () => {
  test("after hacopa ticket create and a refresh, the new card is there and the selection has not moved", async () => {
    const loaded = await fourColumns(6);
    const { app } = loaded;
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("right");
    await arrow("down");
    expect(selectedId(app)).toBe(6);

    const created = JSON.parse(
      await runElsewhere(loaded, ["ticket", "create", "--title", "Made elsewhere", "--json"]),
    ) as { id: number; status: string };
    const frame = await refresh();
    expect(selectedId(app)).toBe(6);
    expect(boardCursor(setup)).toBe(6);
    const column = FOUR.indexOf(created.status);
    expect(columnsOf(frame, FOUR)[column]?.at(-1)).toBe(created.id);
    expect(frame).toContain(`#${created.id} Made elsewhere`);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("the cursor follows its ticket to another column", async () => {
    const loaded = await fourColumns(6);
    const { app } = loaded;
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("down");
    expect(selectedId(app)).toBe(5);
    await runElsewhere(loaded, ["ticket", "update", "5", "--status", "Done"]);
    const frame = await refresh();
    expect(boardCursor(setup)).toBe(5);
    expect(columnsOf(frame, FOUR)[2]).toEqual([3, 5]);
  });

  test("the selected ticket deleted elsewhere: the cursor goes to the next one in order", async () => {
    const loaded = await fourColumns(6);
    const { app } = loaded;
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("right");
    expect(selectedId(app)).toBe(2);
    await runElsewhere(loaded, ["ticket", "delete", "2"]);
    await refresh();
    expect(selectedId(app)).toBe(3);
    expect(boardCursor(setup)).toBe(3);
  });
});

/** A column's card borders, top and bottom, as drawn: a part card shows one without the other. */
function cardEdges(frame: string, name: string): { tops: number; bottoms: number } {
  const header = headerLine(frame, name);
  const from = columnOf(header, ` ${heading(name)}`) - 3;
  const cells = lines(frame).map((line) => [...line].slice(from, from + 2).join(""));
  return {
    tops: cells.filter((cell) => cell === "│┌").length,
    bottoms: cells.filter((cell) => cell === "│└").length,
  };
}

describe("the board's scrolling", () => {
  // The column's cards get the terminal's height less 8 rows (the shell's 5 and the panel's 3).
  // Plain cards take 3 rows: height 30 -> room 22 -> 7 cards; 31 -> 23 -> 7; 32 -> 24 -> 8.
  const WHOLE_CARDS = { 30: 7, 31: 7, 32: 8, 33: 8, 34: 8 } as const;
  const HEIGHTS = [30, 31, 32, 33, 34] as const;

  test.each(HEIGHTS)("at a height of %i only whole cards are drawn", async (height) => {
    const loaded = await ticketsProject(spread(20, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { width: 120, height });
    const frame = setup.captureCharFrame();
    const whole = WHOLE_CARDS[height];
    expect(cardEdges(frame, "To do")).toEqual({ tops: whole, bottoms: whole });
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(0, whole));
  });

  test.each([80, 120])(
    "at %i columns a column whose cards do not fit shows a scrollbar beside them, its thumb its share",
    async (width) => {
      const loaded = await ticketsProject([
        ...spread(20, ["To do"]),
        { title: "Alone", status: "Done" },
      ]);
      const { setup } = await mountTickets(mount, loaded, { width, height: 30 });
      const frame = setup.captureCharFrame();
      expect(cardLines(frame, 1)[0]).toMatch(/^ #1 Ticket 1 +$/);
      const bar = barOf(frame, "To do");
      expect(bar).toHaveLength(22);
      expect(bar).toMatch(/^█+[▀▄]? +$/);
      expect(barOf(frame, "In progress")).not.toMatch(/[█▀▄]/);
      expect(barOf(frame, "Done")).not.toMatch(/[█▀▄]/);
      expect(frame).not.toMatch(/more (above|below)/);
      // 7 of 20 cards show in 22 rows.
      const { drawn, share } = thumbOf(setup);
      expect(share).toBeCloseTo((22 * 7) / 20);
      expect(Math.abs(drawn - share)).toBeLessThanOrEqual(1);
    },
  );

  test("a column's scrollbar stands a cell from its cards, and a column that fits keeps the cell", async () => {
    const loaded = await ticketsProject([
      ...spread(20, ["To do"]),
      { title: "Alone", status: "In progress" },
    ]);
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    const frame = setup.captureCharFrame();
    const titleRow = lines(frame)[rowOf(frame, "#1 ")] ?? "";
    const todo = barCell(frame, "To do");
    expect(charAt(titleRow, todo.x - 2)).toBe("│");
    expect(charAt(titleRow, todo.x - 1)).toBe(" ");
    expect(charAt(titleRow, todo.x)).toBe("█");
    // The card's own right border is the last cell before the panel's.
    expect(charAt(titleRow, barCell(frame, "In progress").x)).toBe("│");
  });

  test("each column's thumb follows that column's own scroll", async () => {
    // To do holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(40, ["To do", "In progress"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    const atTop = barOf(setup.captureCharFrame(), "To do");
    expect(atTop).toMatch(/^█/);

    const mid = await wheel(setup, "To do", "down", 5);
    const scrolled = barOf(mid, "To do");
    expect(scrolled.search(/[█▀▄]/)).toBeGreaterThan(0);
    expect(scrolled).toMatch(/ $/);
    expect(barOf(mid, "In progress")).toBe(atTop);

    const atEnd = barOf(await press(END), "To do");
    expect(atEnd).toMatch(/^ /);
    expect(atEnd).toMatch(/█$/);
  });

  test("a click on a column's scrollbar track and a drag of its thumb scroll that column alone", async () => {
    // To do holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(40, ["To do", "In progress"]));
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await arrow("down");
    expect(selectedId(loaded.app)).toBe(3);
    const { x, y } = barCell(setup.captureCharFrame(), "To do");
    const firstShown = (frame: string) => columnsOf(frame, ["To do"])[0]?.[0] ?? -1;
    const thumbRow = (frame: string) => y + barOf(frame, "To do").search(/[█▀▄]/);

    const clicked = await step(setup, () => setup.mockMouse.click(x, y + 21));
    // Of 20 cards, 7 show: a click near the track's end scrolls past the middle.
    expect(firstShown(clicked)).toBeGreaterThan(13);
    expect(columnsOf(clicked, ["In progress"])[0]?.[0]).toBe(2);
    // The cursor stays on its card, off screen now.
    expect(selectedId(loaded.app)).toBe(3);
    expect(boardCursor(setup)).toBeNull();

    const down = await step(setup, () => setup.mockMouse.drag(x, thumbRow(clicked), x, y + 40));
    expect(columnsOf(down, ["To do"])[0]?.at(-1)).toBe(39);
    expect(barOf(down, "To do")).toMatch(/█$/);

    const up = await step(setup, () => setup.mockMouse.drag(x, thumbRow(down), x, y - 10));
    expect(firstShown(up)).toBe(1);
    expect(barOf(up, "To do")).toMatch(/^█/);
  });

  test("creating a ticket in a long column scrolls the new card into view when the form closes", async () => {
    const loaded = await ticketsProject(spread(30, ["To do"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 24 });
    await press("n");
    await step(setup, () => setup.mockInput.typeText("New bottom card"));
    await press("s", { ctrl: true });
    let frame = setup.captureCharFrame();
    for (let tries = 0; tries < 200; tries++) {
      frame = await step(setup, () => Bun.sleep(2));
      if (
        loaded.app.getState().screens.at(-1)?.kind === "tickets" &&
        frame.includes("New bottom card")
      ) {
        break;
      }
    }
    expect(loaded.app.getState().screens.at(-1)?.kind).toBe("tickets");
    expect(frame).toContain("#31 New bottom card");
    expect(boardCursor(setup)).toBe(31);
    expect(barOf(frame, "To do")).toMatch(/^ .*█$/);
  });

  test("a terminal growing a row at a time draws each new whole card and no part one", async () => {
    const loaded = await ticketsProject(spread(20, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: HEIGHTS[0] });
    for (const height of HEIGHTS) {
      const frame = await resize(setup, 120, height);
      const whole = WHOLE_CARDS[height];
      expect({ height, ...cardEdges(frame, "To do") }).toEqual({
        height,
        tops: whole,
        bottoms: whole,
      });
      expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(0, whole));
    }
  });

  // At height 30 (room 22) plain cards hold 7; at 50 (room 42), 14.
  test("a taller terminal fills every column, the cursor's and the others", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await press(END);
    const [shown] = columnsOf(setup.captureCharFrame(), ["To do"]);
    expect(shown).toEqual(loaded.ids.slice(33));

    const frame = await resize(setup, 120, 50);
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(26));
    expect(boardCursor(setup)).toBe(40);
  });

  test("a taller terminal draws more cards of a column scrolled to its top", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    expect(columnsOf(setup.captureCharFrame(), ["To do"])[0]).toEqual(loaded.ids.slice(0, 7));
    const frame = await resize(setup, 120, 50);
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(0, 14));
    expect(boardCursor(setup)).toBe(1);
  });

  test("a taller terminal fills a scrolled column while the cursor rests on an empty one", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { press, arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await press(END);
    await arrow("right");
    expect(parkedCell(setup)).not.toBeNull();
    const frame = await resize(setup, 120, 50);
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(26));
    expect(parkedCell(setup)).not.toBeNull();
  });

  test("a shorter terminal keeps the cursor's card in view", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 50 });
    await press(END);
    await press(PAGE_UP);
    const before = boardCursor(setup);
    const frame = await resize(setup, 120, 30);
    expect(boardCursor(setup)).toBe(before);
    const shown = columnsOf(frame, ["To do"])[0] ?? [];
    expect(shown).toHaveLength(7);
    expect(shown).toContain(before ?? -1);
  });

  test("a resize that widens the cards as the cursor's column starts to overflow keeps its card in view", async () => {
    const loaded = await ticketsProject(spread(5, ["To do"]));
    // At 76x24 the 5 cards fit; at 82x20 the column overflows, and its bar takes back the 2 cells
    // the wider board gave its cards, so their width is the same.
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 76, height: 24 });
    for (let turn = 0; turn < 4; turn++) await arrow("down");
    expect(boardCursor(setup)).toBe(5);
    expect(barOf(setup.captureCharFrame(), "To do")).not.toMatch(/[█▀▄]/);
    const frame = await resize(setup, 82, 20);
    expect(barOf(frame, "To do")).toMatch(/[█▀▄]/);
    expect(columnsOf(frame, ["To do"])[0]).toContain(5);
    expect(boardCursor(setup)).toBe(5);
  });

  test("a narrower terminal that fits fewer columns keeps the cursor's column in view", async () => {
    const loaded = await fourColumns(8);
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    for (let turn = 0; turn < 3; turn++) await arrow("right");
    expect(boardCursor(setup)).toBe(4);
    const frame = await resize(setup, 60, 30);
    expect(headerLine(frame, "Won't do")).toMatch(/^ « │ .*Won't do/);
    expect(frame).not.toContain(" To do ");
    expect(boardCursor(setup)).toBe(4);
  });

  test("a status moved elsewhere while the board is scrolled sideways: its column stays in view", async () => {
    const loaded = await fourColumns(8);
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { width: 60 });
    for (let turn = 0; turn < 3; turn++) await arrow("right");
    await runElsewhere(loaded, ["status", "move", "Won't do", "--before", "To do"]);
    const frame = await refresh();
    expect(boardCursor(setup)).toBe(4);
    expect(headerLine(frame, "Won't do")).toMatch(/^ {3}│ ● Won't do/);
    expect(columnsOf(frame, ["Won't do"])[0]).toContain(4);
  });

  test("a cursor resting on an empty column that fills and empties again stays on the selection", async () => {
    const loaded = await ticketsProject([
      { title: "A", status: "To do" },
      { title: "B", status: "Done" },
    ]);
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("right");
    expect(parkedCell(setup)).not.toBeNull();
    const made = JSON.parse(
      await runElsewhere(loaded, [
        "ticket",
        "create",
        "--title",
        "C",
        "--status",
        "In progress",
        "--json",
      ]),
    ) as { id: number };
    await refresh();
    expect(boardCursor(setup)).toBe(1);
    await runElsewhere(loaded, ["ticket", "delete", String(made.id)]);
    await refresh();
    expect(boardCursor(setup)).toBe(1);
    expect(parkedCell(setup)).toBeNull();
  });

  test("a column that shrinks keeps its clamped place when it grows again", async () => {
    const loaded = await ticketsProject([
      { title: "Elsewhere", status: "In progress" },
      ...spread(30, ["To do"]),
    ]);
    const { app, handle, ids } = loaded;
    const todo = ids.slice(1);
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    const scrolled = await wheel(setup, "To do", "down", 30);
    expect(columnsOf(scrolled, ["To do"])[0]?.[0]).toBe(todo[23]);

    for (const id of todo.slice(10)) await deleteTicket(handle, id);
    const shrunk = await step(setup, () => app.actions.refresh());
    expect(columnsOf(shrunk, ["To do"])[0]?.[0]).toBe(todo[3]);
    for (let n = 0; n < 20; n++)
      await createTicket(handle, { title: `More ${n}`, status: "To do" });
    const grown = await step(setup, () => app.actions.refresh());
    expect(columnsOf(grown, ["To do"])[0]?.[0]).toBe(todo[3]);
  });

  test("a wheel scroll queued before a resize that moves another column is kept", async () => {
    // To do holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(60, ["To do", "In progress"]));
    const { arrow, press, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await arrow("right");
    await press(END);
    const frame = setup.captureCharFrame();
    expect(boardCursor(setup)).toBe(60);
    const x = columnOf(headerLine(frame, "To do"), "To do");
    const y = rowOf(frame, " To do ") + 1;
    // The wheel's scroll waits in the queue while the taller layout pulls In progress up.
    await act(async () => {
      await setup.mockMouse.scroll(x, y, "down");
      setup.resize(120, 50);
      await setup.renderOnce();
    });
    const after = await step(setup);
    expect(columnsOf(after, ["To do"])[0]?.[0]).toBe(3);
    // At height 50, 14 cards fit in In progress -> last 14 of 30 even ids start at index 16 (id 34).
    expect(columnsOf(after, ["In progress"])[0]?.[0]).toBe(34);
  });

  test("a move to the next column after the wheel took the cursor off screen lands on a card shown", async () => {
    // To do holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(60, ["To do", "In progress"]));
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    for (let turn = 0; turn < 10; turn++) await arrow("down");
    expect(boardCursor(setup)).toBe(21);
    const scrolled = await wheel(setup, "To do", "up", 10);
    expect(columnsOf(scrolled, ["To do"])[0]?.[0]).toBe(1);
    expect(boardCursor(setup)).toBeNull();

    // The cursor was on the last card shown (index 6), so it lands on In progress's seventh (id 14).
    const frame = await arrow("right");
    expect(boardCursor(setup)).toBe(14);
    expect(columnsOf(frame, ["In progress"])[0]?.[0]).toBe(2);
  });

  test("a move across an empty column keeps the height on screen into a column scrolled on its own", async () => {
    // To do holds the odd ids, Done the even ones; In progress between them is empty.
    const loaded = await ticketsProject(spread(40, ["To do", "Done"]));
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await arrow("down");
    await arrow("down");
    expect(boardCursor(setup)).toBe(5);
    expect(columnsOf(await wheel(setup, "Done", "down", 5), ["Done"])[0]?.[0]).toBe(12);

    await arrow("right");
    expect(parkedCell(setup)).not.toBeNull();
    const frame = await arrow("right");
    // To do card 2 starts at screen line 6 (0..2, 3..5, 6..8).
    // Done has card 5 (#12) at 0..2, card 6 (#14) at 3..5, card 7 (#16) at 6..8 -> line 6 hits #16.
    expect(boardCursor(setup)).toBe(16);
    expect(columnsOf(frame, ["Done"])[0]?.[0]).toBe(12);
  });

  test("at 60 columns wide, the side marks and the sideways wheel scroll the columns", async () => {
    const loaded = await fourColumns(8);
    const { app } = loaded;
    const { click, setup } = await mountTickets(mount, loaded, { width: 60 });
    let frame = await click("»");
    expect(headerLine(frame, "In progress")).toMatch(/^ « │ ◐ In progress .* Done .*│ »$/);
    frame = await click("»");
    expect(headerLine(frame, "Done")).toMatch(/^ « │ ● Done .* Won't do +2 │$/);
    frame = await click("«");
    expect(headerLine(frame, "In progress")).toMatch(/◐ In progress .* Done /);
    frame = await wheel(setup, "Done", "left");
    expect(headerLine(frame, "To do")).toMatch(/^ {3}│ ○ To do .* In progress .*»$/);
    frame = await wheel(setup, "To do", "right");
    expect(headerLine(frame, "In progress")).toMatch(/^ « │ ◐ In progress/);
    // Scrolling sideways moves no cursor.
    expect(selectedId(app)).toBeNull();
    expect(boardCursor(setup)).toBeNull();
  });
});

describe("the board in help and the palette", () => {
  test("help lists the board's moves under Board, first; the palette leaves them out", async () => {
    const loaded = await ticketsProject(spread(4, BOARD_STATUSES));
    const { press, pressEscape, setup } = await mountTickets(mount, loaded, {
      width: 120,
      height: 60,
    });
    const help = helpBoxRows(await press("?"));
    expect(help.slice(0, 9)).toEqual([
      "Board",
      "↑  Card up",
      "↓  Card down",
      "←  Column left",
      "→  Column right",
      "pgup  Page up",
      "pgdn  Page down",
      "home  First card",
      "end  Last card",
    ]);
    expect(help).toContain("enter  Open ticket");
    await pressEscape();

    await press("k", { ctrl: true });
    for (const query of ["card", "column", "page", "first"]) {
      const rows = boxRows(await step(setup, () => setup.mockInput.typeText(query)), "Commands");
      expect(rows.filter((row) => /Card|Column|Page (up|down)|First card/.test(row))).toEqual([]);
      for (let n = 0; n < query.length; n++) await press("BACKSPACE");
    }
    const open = boxRows(await step(setup, () => setup.mockInput.typeText("open")), "Commands");
    expect(open.some((row) => row.includes("Open ticket"))).toBe(true);
  });
});
