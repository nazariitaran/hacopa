import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { rgbToHex, TextAttributes } from "@opentui/core";
import { act } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import { createTicket, deleteTicket, moveTicket } from "../../../src/service/tickets.ts";
import { setUserSetting } from "../../../src/service/user-settings.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { BoardView } from "../../../src/tui/tickets/board-view.tsx";
import { shownTicket } from "../../../src/tui/tickets/shown.ts";
import { TICKET_VIEW_DEFINITIONS, TicketsPageOf } from "../../../src/tui/tickets/tickets-page.tsx";
import type { TicketViewProps } from "../../../src/tui/tickets/view.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { boxRows } from "../shell/command-lists.tsx";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { columnOf, lines, lineWith, rowOf, strayColours } from "../widgets/helpers.tsx";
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
  const bottom = cellAt(setup, row + 2, at - 2);
  expect([top?.char, bottom?.char]).toEqual(["┌", "└"]);
  expect(bottom?.fg).toBe(top?.fg);
  return { border: top?.fg, background: cellAt(setup, row, at)?.bg };
}

/** The colour of a column panel's top-left corner. */
function columnBorder(setup: Mounted, name: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, ` ${heading(name)} `);
  const corner = cellAt(setup, row - 1, columnOf(headerLine(frame, name), heading(name)) - 4);
  expect(corner?.char).toBe("┌");
  return corner?.fg;
}

/** The rows of the board, from its first panel's top border to its last's bottom one. */
function boardRows(frame: string): string[] {
  const all = lines(frame);
  const top = all.findIndex((line) => line.includes("┌", 2));
  const bottom = all.findLastIndex((line) => line.includes("┘", 2) && !line.startsWith("└"));
  return all.slice(top, bottom + 1);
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

/** The board of `SAMPLE` with the cursor on its second card, by the terminal's width. */
const BOARD_AT: Record<number, string[]> = {
  80: [
    "│ ┌───────────────────────┐ ┌───────────────────────┐ ┌───────────────────────┐│",
    "│ │ ○ TO DO             3 │ │ ◐ IN PROGRESS       1 │ │ ● DONE              0 ││",
    "│ │┌─────────────────────┐│ │┌─────────────────────┐│ │ No tickets            ││",
    "│ ││ #1 Fix the parser   ││ ││ #4 Started          ││ │                       ││",
    "│ ││ #bug #cli      @ada ││ ││              @grace ││ │                       ││",
    "│ │└─────────────────────┘│ │└─────────────────────┘│ │                       ││",
    "│ │┌─────────────────────┐│ │                       │ │                       ││",
    "│ ││ #2 Draw the board … ││ │                       │ │                       ││",
    "│ ││ #tui                ││ │                       │ │                       ││",
    "│ │└─────────────────────┘│ │                       │ │                       ││",
    "│ │┌─────────────────────┐│ │                       │ │                       ││",
    "│ ││ #3 Plain            ││ │                       │ │                       ││",
    "│ ││                     ││ │                       │ │                       ││",
    "│ │└─────────────────────┘│ │                       │ │                       ││",
    "│ │                       │ │                       │ │                       ││",
    "│ │                       │ │                       │ │                       ││",
    "│ │                       │ │                       │ │                       ││",
    "│ └───────────────────────┘ └───────────────────────┘ └───────────────────────┘│",
  ],
  120: [
    "│ ┌────────────────────────────────────┐ ┌─────────────────────────────────────┐ ┌────────────────────────────────────┐│",
    "│ │ ○ TO DO                          3 │ │ ◐ IN PROGRESS                     1 │ │ ● DONE                           0 ││",
    "│ │┌──────────────────────────────────┐│ │┌───────────────────────────────────┐│ │ No tickets                         ││",
    "│ ││ #1 Fix the parser                ││ ││ #4 Started                        ││ │                                    ││",
    "│ ││ #bug #cli                   @ada ││ ││                            @grace ││ │                                    ││",
    "│ │└──────────────────────────────────┘│ │└───────────────────────────────────┘│ │                                    ││",
    "│ │┌──────────────────────────────────┐│ │                                     │ │                                    ││",
    "│ ││ #2 Draw the board as cards in b… ││ │                                     │ │                                    ││",
    "│ ││ #tui                             ││ │                                     │ │                                    ││",
    "│ │└──────────────────────────────────┘│ │                                     │ │                                    ││",
    "│ │┌──────────────────────────────────┐│ │                                     │ │                                    ││",
    "│ ││ #3 Plain                         ││ │                                     │ │                                    ││",
    "│ ││                                  ││ │                                     │ │                                    ││",
    "│ │└──────────────────────────────────┘│ │                                     │ │                                    ││",
    "│ │                                    │ │                                     │ │                                    ││",
    "│ │                                    │ │                                     │ │                                    ││",
    "│ │                                    │ │                                     │ │                                    ││",
    "│ └────────────────────────────────────┘ └─────────────────────────────────────┘ └────────────────────────────────────┘│",
  ],
};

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

  test("each header has the icon and the name in capitals, bold, in the category colour, and the count at the right", async () => {
    const loaded = await ticketsProject(spread(7, BOARD_STATUSES));
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const header = headerLine(frame, "To do");
    expect(header).toMatch(/│ ○ TO DO +3 │ │ ◐ IN PROGRESS +2 │ │ ● DONE +2 │/);
    const row = rowOf(frame, " TO DO ");
    const at = (text: string, before = 0) => cellAt(setup, row, columnOf(header, text) - before);
    expect([at("TO DO", 2)?.fg, at("TO DO")?.fg]).toEqual([
      DARK.colours.statusUnstarted,
      DARK.colours.statusUnstarted,
    ]);
    expect(at("TO DO")?.bold).toBe(true);
    expect(at("IN PROGRESS")).toMatchObject({ fg: DARK.colours.statusStarted, bold: true });
    expect(at("DONE")?.fg).toBe(DARK.colours.statusComplete);
    expect(at("3")).toMatchObject({ fg: DARK.colours.mutedText, bold: false });
  });

  test("every colour is a token of the theme, dark and light, sideways, with an empty column and without focus", async () => {
    for (const theme of [DARK, LIGHT]) {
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

  test("a card holds the id and the title, then the tags and the assignee, and no description", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#1 Fix the parser");
    expect(lines(frame)[row + 1]).toMatch(/│ #bug #cli +@ada │/);
    expect(lineWith(frame, "#2 ")).toMatch(/#2 Draw the board as cards in b… │/);
    expect(frame).not.toContain("Never on the card");
  });

  test("every card is as tall, stacked with no row between, with or without tags and assignee", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const rows = [1, 2, 3].map((id) => rowOf(frame, `#${id} `));
    expect(rows).toEqual([rows[0] ?? 0, (rows[0] ?? 0) + 4, (rows[0] ?? 0) + 8]);
    // One card's bottom border sits right above the next one's top border.
    expect(lines(frame)[(rows[1] ?? 0) - 2]).toMatch(/^│ │└─+┘│ │/);
    expect(lines(frame)[(rows[1] ?? 0) - 1]).toMatch(/^│ │┌─+┐│ │/);
    // The third card has neither: its second line is blank inside its border.
    expect(lines(frame)[(rows[2] ?? 0) + 1]).toMatch(/││ +││ │/);
  });

  test("the title is bold and the id is not; tags are in the accent colour, the assignee in focus", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#1 Fix the parser");
    const line = lines(frame)[row] ?? "";
    expect(cellAt(setup, row, columnOf(line, "#1"))).toMatchObject({
      fg: DARK.colours.mutedText,
      bold: false,
    });
    for (const at of [0, 4, 13]) {
      expect(cellAt(setup, row, columnOf(line, "Fix the parser") + at)).toMatchObject({
        fg: DARK.colours.text,
        bold: true,
      });
    }
    const below = lines(frame)[row + 1] ?? "";
    for (const text of ["#bug", "#cli"]) {
      expect(cellAt(setup, row + 1, columnOf(below, text))?.fg).toBe(DARK.colours.accent);
    }
    expect(cellAt(setup, row + 1, columnOf(below, "@ada"))?.fg).toBe(DARK.colours.focus);
    expect(DARK.colours.accent).not.toBe(DARK.colours.focus);
  });

  test("the cursor's card is tinted with a focus border, its column's border is focus, the rest border", async () => {
    const loaded = await ticketsProject(SAMPLE);
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("down");
    const { colours } = DARK;
    // Its whole border is focus, though the cards above and below touch it.
    expect(cardLook(setup, 2)).toEqual({ border: colours.focus, background: colours.selection });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#2 ");
    const from = columnOf(lineWith(frame, "#2 "), "#2 ") - 2;
    for (const edge of [row - 1, row + 2]) {
      const width = (lines(frame)[edge]?.slice(from).split("│")[0] ?? "").length;
      const cells = Array.from({ length: width }, (_, at) => cellAt(setup, edge, from + at)?.fg);
      expect(new Set(cells)).toEqual(new Set([colours.focus]));
    }
    for (const id of [1, 3, 4]) {
      expect(cardLook(setup, id)).toEqual({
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
    const { colours } = DARK;
    expect(cardLook(setup, 2)).toEqual({ border: colours.mutedText, background: colours.surface });
    expect(cardLook(setup, 1)).toEqual({ border: colours.border, background: colours.background });
    expect(columnBorder(setup, "To do")).toBe(colours.border);
  });

  test("an empty column says so inside its panel", async () => {
    const loaded = await ticketsProject([{ title: "Only", status: "To do" }]);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const below = lines(frame)[rowOf(frame, " TO DO ") + 1] ?? "";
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

  test.each([80, 120])("at %i columns the board draws as panels of cards", async (width) => {
    const loaded = await ticketsProject(SAMPLE);
    const { arrow, setup } = await mountTickets(mount, loaded, { width, height: 24 });
    await arrow("down");
    expect(boardCursor(setup)).toBe(2);
    expect(boardRows(setup.captureCharFrame())).toEqual(BOARD_AT[width] ?? []);
  });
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
    await press(PAGE_DOWN);
    expect(ids.indexOf(boardCursor(setup) ?? -1)).toBeGreaterThan(1);
    // The cards on screen fill the column's height and no more.
    const drawn = columnsOf(setup.captureCharFrame(), ["To do"])[0] ?? [];
    expect(drawn.length).toBeLessThan(ids.length);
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
    expect(parked?.row).toBe(rowOf(frame, " TO DO ") + 1);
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
    // Each card's bottom border, and the next card's top border right below it.
    const clicks = [
      { row: row + 2, selects: 1 },
      { row: row + 3, selects: 2 },
      { row: row + 7, selects: 3 },
      { row: row + 6, selects: 2 },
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
    const x = columnOf(headerLine(before, "To do"), "TO DO");
    const y = rowOf(before, " TO DO ") + 2;
    let frame = before;
    for (let turn = 0; turn < 3; turn++) {
      frame = await step(setup, () => setup.mockMouse.scroll(x, y, "down"));
    }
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
    expect(first).toContain(" TO DO ");
    expect(first).not.toContain("WON'T DO");
    expect(headerLine(first, "To do")).toMatch(/│ »│$/);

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
    expect(last).not.toContain(" TO DO ");
    expect(headerLine(last, "Won't do")).toMatch(/^│ « │/);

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
  // The column's cards get the terminal's height less 9 rows: the shell's 6 and the panel's 3. A
  // card takes 4 of them; the heights leave 1, 2, 3, 0 and 1 rows below the last whole card.
  const WHOLE_CARDS = { 30: 5, 31: 5, 32: 5, 33: 6, 34: 6 } as const;
  const HEIGHTS = [30, 31, 32, 33, 34] as const;

  test.each(HEIGHTS)("at a height of %i only whole cards are drawn", async (height) => {
    const loaded = await ticketsProject(spread(20, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { width: 120, height });
    const frame = setup.captureCharFrame();
    const whole = WHOLE_CARDS[height];
    expect(cardEdges(frame, "To do")).toEqual({ tops: whole, bottoms: whole });
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(0, whole));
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

  // At a height of 30 the board's columns hold 5 cards; at 50, 10.
  test("a taller terminal fills every column, the cursor's and the others", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await press(END);
    const [shown] = columnsOf(setup.captureCharFrame(), ["To do"]);
    expect(shown).toEqual(loaded.ids.slice(35));

    const frame = await resize(setup, 120, 50);
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(30));
    expect(boardCursor(setup)).toBe(40);
  });

  test("a taller terminal draws more cards of a column scrolled to its top", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    expect(columnsOf(setup.captureCharFrame(), ["To do"])[0]).toEqual(loaded.ids.slice(0, 5));
    const frame = await resize(setup, 120, 50);
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(0, 10));
    expect(boardCursor(setup)).toBe(1);
  });

  test("a taller terminal fills a scrolled column while the cursor rests on an empty one", async () => {
    const loaded = await ticketsProject(spread(40, ["To do"]));
    const { press, arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await press(END);
    await arrow("right");
    expect(parkedCell(setup)).not.toBeNull();
    const frame = await resize(setup, 120, 50);
    expect(columnsOf(frame, ["To do"])[0]).toEqual(loaded.ids.slice(30));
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
    expect(shown).toHaveLength(5);
    expect(shown).toContain(before ?? -1);
  });

  test("a narrower terminal that fits fewer columns keeps the cursor's column in view", async () => {
    const loaded = await fourColumns(8);
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    for (let turn = 0; turn < 3; turn++) await arrow("right");
    expect(boardCursor(setup)).toBe(4);
    const frame = await resize(setup, 60, 30);
    expect(headerLine(frame, "Won't do")).toMatch(/│ « │ .*WON'T DO/);
    expect(frame).not.toContain(" TO DO ");
    expect(boardCursor(setup)).toBe(4);
  });

  test("a status moved elsewhere while the board is scrolled sideways: its column stays in view", async () => {
    const loaded = await fourColumns(8);
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { width: 60 });
    for (let turn = 0; turn < 3; turn++) await arrow("right");
    await runElsewhere(loaded, ["status", "move", "Won't do", "--before", "To do"]);
    const frame = await refresh();
    expect(boardCursor(setup)).toBe(4);
    expect(headerLine(frame, "Won't do")).toMatch(/^│ {3}│ ● WON'T DO/);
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
    expect(columnsOf(scrolled, ["To do"])[0]?.[0]).toBe(todo[25]);

    for (const id of todo.slice(10)) await deleteTicket(handle, id);
    const shrunk = await step(setup, () => app.actions.refresh());
    expect(columnsOf(shrunk, ["To do"])[0]?.[0]).toBe(todo[5]);
    for (let n = 0; n < 20; n++)
      await createTicket(handle, { title: `More ${n}`, status: "To do" });
    const grown = await step(setup, () => app.actions.refresh());
    expect(columnsOf(grown, ["To do"])[0]?.[0]).toBe(todo[5]);
  });

  test("a wheel scroll queued before a resize that moves another column is kept", async () => {
    // To do holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(60, ["To do", "In progress"]));
    const { arrow, press, setup } = await mountTickets(mount, loaded, { width: 120, height: 30 });
    await arrow("right");
    await press(END);
    const frame = setup.captureCharFrame();
    expect(boardCursor(setup)).toBe(60);
    const x = columnOf(headerLine(frame, "To do"), "TO DO");
    const y = rowOf(frame, " TO DO ") + 1;
    // The wheel's scroll waits in the queue while the taller layout pulls In progress up.
    await act(async () => {
      await setup.mockMouse.scroll(x, y, "down");
      setup.resize(120, 50);
      await setup.renderOnce();
    });
    const after = await step(setup);
    expect(columnsOf(after, ["To do"])[0]?.[0]).toBe(3);
    expect(columnsOf(after, ["In progress"])[0]?.[0]).toBe(42);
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

    // The cursor was on the last card shown, so it lands on In progress's fifth.
    const frame = await arrow("right");
    expect(boardCursor(setup)).toBe(10);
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
    expect(boardCursor(setup)).toBe(16);
    expect(columnsOf(frame, ["Done"])[0]?.[0]).toBe(12);
  });

  test("at 60 columns wide, the side marks and the sideways wheel scroll the columns", async () => {
    const loaded = await fourColumns(8);
    const { app } = loaded;
    const { click, setup } = await mountTickets(mount, loaded, { width: 60 });
    let frame = await click("»");
    expect(headerLine(frame, "In progress")).toMatch(/│ « │ ◐ IN PROGRESS .* DONE .*│ »│$/);
    frame = await click("»");
    expect(headerLine(frame, "Done")).toMatch(/│ « │ ● DONE .* WON'T DO +2 │ {2}│$/);
    frame = await click("«");
    expect(headerLine(frame, "In progress")).toMatch(/◐ IN PROGRESS .* DONE /);
    frame = await wheel(setup, "Done", "left");
    expect(headerLine(frame, "To do")).toMatch(/│ {3}│ ○ TO DO .* IN PROGRESS .*»│$/);
    frame = await wheel(setup, "To do", "right");
    expect(headerLine(frame, "In progress")).toMatch(/│ « │ ◐ IN PROGRESS/);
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
    const help = boxRows(await press("?"), "Help");
    expect(help.slice(0, 9)).toEqual([
      "› Board",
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
