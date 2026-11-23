import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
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
import {
  cellColours,
  columnOf,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";
import {
  BOARD_STATUSES,
  cliRankOrder,
  mountTickets,
  rankOrder,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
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

/** Turns the wheel over the first card row of a column, `times` times. */
async function wheel(
  setup: Mounted,
  status: string,
  direction: "up" | "down" | "left" | "right",
  times = 1,
): Promise<string> {
  let frame = setup.captureCharFrame();
  for (let turn = 0; turn < times; turn++) {
    const x = columnOf(headerLine(frame, status), status);
    const y = rowOf(frame, ` ${status} `) + 1;
    frame = await step(setup, () => setup.mockMouse.scroll(x, y, direction));
  }
  return frame;
}

/**
 * The ids on the cards under each named header, top to bottom, as drawn: a column runs from its
 * header's icon to the next column's.
 */
function columnsOf(frame: string, names: readonly string[]): number[][] {
  const all = lines(frame);
  const row = all.findIndex((line) => names.every((name) => line.includes(` ${name}`)));
  if (row < 0) throw new Error(`no header row holds ${names.join(", ")}:\n${frame}`);
  const header = all[row] ?? "";
  const starts = names.map((name) => columnOf(header, ` ${name}`) - 1);
  return names.map((_, index) => {
    const from = starts[index] ?? 0;
    const to = starts[index + 1];
    const ids: number[] = [];
    for (const line of all.slice(row + 1)) {
      const cells = [...line].slice(from, to).join("");
      for (const match of cells.matchAll(/#(\d+)/g)) ids.push(Number(match[1]));
    }
    return ids;
  });
}

/** The line of the card under the cursor. */
function cursorLine(frame: string): string {
  return lineWith(frame, "› #");
}

/** The id on the card under the cursor. */
function cursorId(frame: string): number {
  const line = cursorLine(frame);
  return Number(/› #(\d+)/.exec(line)?.[1]);
}

/** The header row of the board: the one that holds the first status shown. */
function headerLine(frame: string, name: string): string {
  return lineWith(frame, ` ${name} `);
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

describe("the board's columns", () => {
  test("a project with 5 tickets: each is in its status's column, in rank order", async () => {
    const loaded = await ticketsProject([
      { title: "First", status: "Todo" },
      { title: "Second", status: "In progress" },
      { title: "Third", status: "Todo" },
      { title: "Fourth", status: "Done" },
      { title: "Fifth", status: "Todo" },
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
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([
      [fifth, third, first],
      [second],
      [fourth],
      [],
    ]);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("no Backlog column, and the board lists no backlog ticket", async () => {
    const loaded = await ticketsProject(spread(6, ["Backlog", ...BOARD_STATUSES]));
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    expect(headerLine(frame, "Todo")).not.toContain("Backlog");
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([[2], [3], [4], [5]]);
    expect(frame).not.toContain("#1 ");
    expect(frame).not.toContain("#6 ");
  });

  test("each header has the status's icon and name in its category colour, and its count", async () => {
    const loaded = await ticketsProject(spread(7, BOARD_STATUSES));
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const header = headerLine(setup.captureCharFrame(), "Todo");
    expect(header).toMatch(/○ Todo +2 +◐ In progress +2 +● Done +2 +● Won't do +1/);
    const cells = cellColours(setup.captureSpans(), rowOf(setup.captureCharFrame(), " Todo "));
    const colourAt = (text: string, before = 0) => cells[columnOf(header, text) - before]?.fg;
    expect([colourAt("Todo", 2), colourAt("Todo")]).toEqual([
      DARK.colours.statusUnstarted,
      DARK.colours.statusUnstarted,
    ]);
    expect(colourAt("In progress")).toBe(DARK.colours.statusStarted);
    expect(colourAt("Done")).toBe(DARK.colours.statusComplete);
    expect(colourAt("2")).toBe(DARK.colours.mutedText);
  });

  test("every colour is a token of the theme, dark and light, sideways and with an empty column", async () => {
    for (const theme of [DARK, LIGHT]) {
      const loaded = await ticketsProject([
        { title: "Tagged", status: "Todo", tags: ["cli"], assignee: "ada" },
        { title: "Started", status: "In progress" },
      ]);
      setUserSetting(loaded.fixture.env, "theme", theme.name);
      await loaded.app.actions.refresh();
      const { arrow, setup } = await mountTickets(mount, loaded, { width: 60 });
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
      await arrow("right");
      await arrow("right");
      expect(setup.captureCharFrame()).toContain("› No tickets");
      expect(strayColours(setup.captureSpans(), theme)).toEqual([]);
    }
  });

  test("a card holds the id and the title, then the tags and the assignee", async () => {
    const loaded = await ticketsProject([
      { title: "Fix the parser", status: "Todo", tags: ["cli", "bug"], assignee: "ada" },
    ]);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, "#1 Fix the parser");
    expect(lines(frame)[row + 1]).toMatch(/bug, cli +@ada/);
  });

  test("an empty column says so", async () => {
    const loaded = await ticketsProject([{ title: "Only", status: "Todo" }]);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    const below = lines(frame)[rowOf(frame, " Todo ") + 1] ?? "";
    expect(below.match(/No tickets/g)).toHaveLength(3);
  });

  test("a title holding an escape sequence draws as plain characters", async () => {
    const loaded = await ticketsProject([{ title: "Plain", status: "Todo" }]);
    const { setup, refresh } = await mountTickets(mount, loaded, { width: 120 });
    writeTitle(loaded, loaded.ids[0] ?? -1, "a \x1b[31mred\x1b[0m word\x1b]52;c;aGk=\x07!");
    const frame = await refresh();
    expect(frame).toContain("#1 a red word!");
    expect(frame).not.toContain("\x1b");
    const spans = setup.captureSpans().lines[rowOf(frame, "a red word")]?.spans ?? [];
    const red = spans.find((span) => span.text.includes("red"));
    expect(red?.text).toContain("a red word!");
  });
});

describe("the board's cursor", () => {
  test("up and down move within a column, left and right between columns", async () => {
    const loaded = await ticketsProject(spread(8, BOARD_STATUSES));
    const { app } = loaded;
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(cursorId(setup.captureCharFrame())).toBe(1);
    expect(selectedId(app)).toBeNull();

    expect(cursorId(await arrow("down"))).toBe(5);
    expect(selectedId(app)).toBe(5);
    await arrow("down");
    expect(selectedId(app)).toBe(5);
    // The card at the same height in the next column.
    expect(cursorId(await arrow("right"))).toBe(6);
    expect(cursorId(await arrow("up"))).toBe(2);
    expect(cursorId(await arrow("right"))).toBe(3);
    expect(cursorId(await arrow("right"))).toBe(4);
    await arrow("right");
    expect(selectedId(app)).toBe(4);
    expect(cursorId(await arrow("left"))).toBe(3);
  });

  test("moving into a shorter column lands on its last card", async () => {
    const loaded = await ticketsProject([
      { title: "A", status: "Todo" },
      { title: "B", status: "Todo" },
      { title: "C", status: "Todo" },
      { title: "D", status: "In progress" },
    ]);
    const { arrow } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("down");
    await arrow("down");
    expect(cursorId(await arrow("right"))).toBe(4);
  });

  test("pageup, pagedown, home and end move within the column", async () => {
    const loaded = await ticketsProject(spread(40, ["Todo"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    const ids = loaded.ids;
    let frame = await press(END);
    expect(cursorId(frame)).toBe(ids.at(-1) ?? -1);
    expect(frame).not.toContain("#1 Ticket 1 ");
    frame = await press(HOME);
    expect(cursorId(frame)).toBe(ids[0] ?? -1);
    frame = await press(PAGE_DOWN);
    const page = (ids.indexOf(cursorId(frame)) ?? 0) - 0;
    expect(page).toBeGreaterThan(1);
    // The cards on screen fill the column's height and no more.
    const drawn = columnsOf(setup.captureCharFrame(), ["Todo"])[0] ?? [];
    expect(drawn.length).toBeLessThan(ids.length);
    frame = await press(PAGE_UP);
    expect(cursorId(frame)).toBe(ids[0] ?? -1);
  });

  test("an empty column holds the cursor, shows no card under it and reports none", async () => {
    const loaded = await ticketsProject([
      { title: "A", status: "Todo" },
      { title: "B", status: "Done" },
    ]);
    const { app } = loaded;
    const { app: drawn, arrow, enter, setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(shownTicket(drawn)).toBe(1);
    const frame = await arrow("right");
    expect(frame).not.toContain("› #");
    expect(lineWith(frame, "› No tickets")).toContain("#1 A");
    expect(shownTicket(drawn)).toBeUndefined();
    expect(selectedId(app)).toBeNull();
    // Nothing to open.
    await enter();
    expect(app.getState().notice).toBeNull();
    expect(cursorId(await arrow("right"))).toBe(2);
    expect(shownTicket(drawn)).toBe(2);
    // Back across the empty column to the first.
    expect(await arrow("left")).toContain("› No tickets");
    expect(cursorId(await arrow("left"))).toBe(1);
    expect(setup.captureCharFrame()).not.toContain("› No tickets");
  });

  test("with every ticket in the backlog the cursor rests on the first column", async () => {
    const loaded = await ticketsProject([{ title: "Later", status: "Backlog" }]);
    const { app: drawn, setup } = await mountTickets(mount, loaded, { width: 120 });
    const frame = setup.captureCharFrame();
    expect(frame).toContain("› No tickets");
    expect(shownTicket(drawn)).toBeUndefined();
  });

  test("the cursor starts on the selected ticket", async () => {
    const loaded = await ticketsProject(spread(8, BOARD_STATUSES));
    loaded.app.actions.selectTicket(7);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    expect(cursorId(setup.captureCharFrame())).toBe(7);
  });
});

describe("the board with the mouse", () => {
  test("a click selects a card, and a second click opens it", async () => {
    const loaded = await ticketsProject(spread(4, BOARD_STATUSES));
    const { app } = loaded;
    opened.length = 0;
    const { click } = await mountTickets(mount, loaded, {
      width: 120,
      screens: RECORDING_SCREENS,
    });
    const frame = await click("#3 Ticket 3");
    expect(selectedId(app)).toBe(3);
    expect(cursorId(frame)).toBe(3);
    expect(opened).toEqual([]);
    await click("#3 Ticket 3");
    expect(opened).toEqual([3]);
    // A click on another card selects it; a click on the first again selects it back.
    await click("#2 Ticket 2");
    expect(selectedId(app)).toBe(2);
    expect(opened).toEqual([3]);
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
      ...spread(30, ["Todo"]),
      { title: "Other", status: "In progress" },
    ]);
    const { app } = loaded;
    const { app: drawn, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    const before = setup.captureCharFrame();
    const x = columnOf(headerLine(before, "Todo"), "Todo");
    const y = rowOf(before, " Todo ") + 2;
    let frame = before;
    for (let turn = 0; turn < 3; turn++) {
      frame = await step(setup, () => setup.mockMouse.scroll(x, y, "down"));
    }
    expect(frame).not.toContain("› #1 ");
    expect(columnsOf(frame, ["Todo"])[0]?.[0]).toBe(4);
    expect(selectedId(app)).toBeNull();
    expect(shownTicket(drawn)).toBe(1);
    expect(frame).toContain("#31 Other");
  });

  test("a click on an empty column puts the cursor there", async () => {
    const loaded = await ticketsProject([{ title: "A", status: "Todo" }]);
    const { app: drawn, click } = await mountTickets(mount, loaded, { width: 120 });
    const frame = await click("Won't do");
    expect(frame).not.toContain("› #");
    expect(shownTicket(drawn)).toBeUndefined();
  });
});

describe("the board when the columns do not fit", () => {
  test("at 60 columns wide with 4 statuses, moving right keeps the selected column in the frame", async () => {
    const loaded = await ticketsProject(spread(8, BOARD_STATUSES));
    const { app } = loaded;
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 60 });
    const first = setup.captureCharFrame();
    expect(first).toContain(" Todo ");
    expect(first).not.toContain("Won't do");
    expect(headerLine(first, "Todo")).toMatch(/»│$/);

    const statuses = [...BOARD_STATUSES];
    for (const [step, status] of statuses.entries()) {
      const frame = step === 0 ? first : await arrow("right");
      const selected = app
        .getState()
        .project?.tickets.find((ticket) => ticket.id === cursorId(frame));
      expect(selected?.status).toBe(status);
      expect(headerLine(frame, status)).toContain(status);
      // The cursor's card sits under its status's header.
      const [ids] = columnsOf(frame, [status]);
      expect(ids).toContain(cursorId(frame));
    }
    const last = setup.captureCharFrame();
    expect(last).not.toContain(" Todo ");
    expect(headerLine(last, "Won't do")).toMatch(/│ «/);

    for (const status of [...statuses].reverse().slice(1)) {
      const frame = await arrow("left");
      expect(headerLine(frame, status)).toContain(status);
    }
  });
});

describe("the board after a refresh", () => {
  test("after hacopa ticket create and a refresh, the new card is there and the selection has not moved", async () => {
    const loaded = await ticketsProject(spread(6, BOARD_STATUSES));
    const { app } = loaded;
    const { arrow, refresh } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("right");
    await arrow("down");
    expect(selectedId(app)).toBe(6);

    const created = JSON.parse(
      await runElsewhere(loaded, ["ticket", "create", "--title", "Made elsewhere", "--json"]),
    ) as { id: number; status: string };
    const frame = await refresh();
    expect(selectedId(app)).toBe(6);
    expect(cursorId(frame)).toBe(6);
    const column = BOARD_STATUSES.indexOf(created.status as (typeof BOARD_STATUSES)[number]);
    expect(columnsOf(frame, BOARD_STATUSES)[column]?.at(-1)).toBe(created.id);
    expect(frame).toContain(`#${created.id} Made elsewhere`);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("the cursor follows its ticket to another column", async () => {
    const loaded = await ticketsProject(spread(6, BOARD_STATUSES));
    const { app } = loaded;
    const { arrow, refresh } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("down");
    expect(selectedId(app)).toBe(5);
    await runElsewhere(loaded, ["ticket", "update", "5", "--status", "Done"]);
    const frame = await refresh();
    expect(cursorId(frame)).toBe(5);
    expect(columnsOf(frame, BOARD_STATUSES)[2]).toEqual([3, 5]);
  });

  test("the selected ticket deleted elsewhere: the cursor goes to the next one in order", async () => {
    const loaded = await ticketsProject(spread(6, BOARD_STATUSES));
    const { app } = loaded;
    const { arrow, refresh } = await mountTickets(mount, loaded, { width: 120 });
    await arrow("right");
    expect(selectedId(app)).toBe(2);
    await runElsewhere(loaded, ["ticket", "delete", "2"]);
    const frame = await refresh();
    expect(selectedId(app)).toBe(3);
    expect(cursorId(frame)).toBe(3);
  });
});

describe("the board's scrolling", () => {
  // At a height of 20 the board's columns hold 6 cards; at 40, 16.
  test("a taller terminal fills every column, the cursor's and the others", async () => {
    const loaded = await ticketsProject(spread(40, ["Todo"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    await press(END);
    const [shown] = columnsOf(setup.captureCharFrame(), ["Todo"]);
    expect(shown).toEqual(loaded.ids.slice(34));

    const frame = await resize(setup, 120, 40);
    expect(columnsOf(frame, ["Todo"])[0]).toEqual(loaded.ids.slice(24));
    expect(cursorId(frame)).toBe(40);
  });

  test("a taller terminal draws more cards of a column scrolled to its top", async () => {
    const loaded = await ticketsProject(spread(40, ["Todo"]));
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    expect(columnsOf(setup.captureCharFrame(), ["Todo"])[0]?.length).toBeLessThan(8);
    const frame = await resize(setup, 120, 40);
    expect(columnsOf(frame, ["Todo"])[0]?.slice(0, 16)).toEqual(loaded.ids.slice(0, 16));
    expect(cursorId(frame)).toBe(1);
  });

  test("a taller terminal fills a scrolled column while the cursor rests on an empty one", async () => {
    const loaded = await ticketsProject(spread(40, ["Todo"]));
    const { press, arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    await press(END);
    expect(await arrow("right")).toContain("› No tickets");
    const frame = await resize(setup, 120, 40);
    expect(columnsOf(frame, ["Todo"])[0]).toEqual(loaded.ids.slice(24));
    expect(frame).toContain("› No tickets");
  });

  test("a shorter terminal keeps the cursor's card in view", async () => {
    const loaded = await ticketsProject(spread(40, ["Todo"]));
    const { press, setup } = await mountTickets(mount, loaded, { width: 120, height: 40 });
    await press(END);
    await press(PAGE_UP);
    const before = cursorId(setup.captureCharFrame());
    const frame = await resize(setup, 120, 20);
    expect(cursorId(frame)).toBe(before);
    const shown = columnsOf(frame, ["Todo"])[0] ?? [];
    expect(shown.length).toBeLessThan(8);
    expect(shown).toContain(before);
  });

  test("a narrower terminal that fits fewer columns keeps the cursor's column in view", async () => {
    const loaded = await ticketsProject(spread(8, BOARD_STATUSES));
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120 });
    for (let turn = 0; turn < 3; turn++) await arrow("right");
    expect(cursorId(setup.captureCharFrame())).toBe(4);
    const frame = await resize(setup, 60, 30);
    expect(headerLine(frame, "Won't do")).toMatch(/│ « .*Won't do/);
    expect(frame).not.toContain(" Todo ");
    expect(cursorId(frame)).toBe(4);
  });

  test("a status moved elsewhere while the board is scrolled sideways: its column stays in view", async () => {
    const loaded = await ticketsProject(spread(8, BOARD_STATUSES));
    const { arrow, refresh } = await mountTickets(mount, loaded, { width: 60 });
    for (let turn = 0; turn < 3; turn++) await arrow("right");
    await runElsewhere(loaded, ["status", "move", "Won't do", "--before", "Todo"]);
    const frame = await refresh();
    expect(cursorId(frame)).toBe(4);
    expect(headerLine(frame, "Won't do")).toMatch(/│ +○? *● Won't do/);
    expect(columnsOf(frame, ["Won't do"])[0]).toContain(4);
  });

  test("a cursor resting on an empty column that fills and empties again stays on the selection", async () => {
    const loaded = await ticketsProject([
      { title: "A", status: "Todo" },
      { title: "B", status: "Done" },
    ]);
    const { arrow, refresh } = await mountTickets(mount, loaded, { width: 120 });
    expect(await arrow("right")).toContain("› No tickets");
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
    expect(cursorId(await refresh())).toBe(1);
    await runElsewhere(loaded, ["ticket", "delete", String(made.id)]);
    const frame = await refresh();
    expect(cursorId(frame)).toBe(1);
    expect(frame).not.toContain("› No tickets");
  });

  test("a column that shrinks keeps its clamped place when it grows again", async () => {
    const loaded = await ticketsProject([
      { title: "Elsewhere", status: "In progress" },
      ...spread(30, ["Todo"]),
    ]);
    const { app, handle, ids } = loaded;
    const todo = ids.slice(1);
    const { setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    const scrolled = await wheel(setup, "Todo", "down", 30);
    expect(columnsOf(scrolled, ["Todo"])[0]?.[0]).toBe(todo[24]);

    for (const id of todo.slice(10)) await deleteTicket(handle, id);
    const shrunk = await step(setup, () => app.actions.refresh());
    expect(columnsOf(shrunk, ["Todo"])[0]?.[0]).toBe(todo[4]);
    for (let n = 0; n < 20; n++) await createTicket(handle, { title: `More ${n}`, status: "Todo" });
    const grown = await step(setup, () => app.actions.refresh());
    expect(columnsOf(grown, ["Todo"])[0]?.[0]).toBe(todo[4]);
  });

  test("a wheel scroll queued before a resize that moves another column is kept", async () => {
    // Todo holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(60, ["Todo", "In progress"]));
    const { arrow, press, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    await arrow("right");
    await press(END);
    const frame = setup.captureCharFrame();
    expect(cursorId(frame)).toBe(60);
    const x = columnOf(headerLine(frame, "Todo"), "Todo");
    const y = rowOf(frame, " Todo ") + 1;
    // The wheel's scroll waits in the queue while the taller layout pulls In progress up.
    await act(async () => {
      await setup.mockMouse.scroll(x, y, "down");
      setup.resize(120, 40);
      await setup.renderOnce();
    });
    const after = await step(setup);
    expect(columnsOf(after, ["Todo"])[0]?.[0]).toBe(3);
    expect(columnsOf(after, ["In progress"])[0]?.[0]).toBe(30);
  });

  test("a move to the next column after the wheel took the cursor off screen lands on a card shown", async () => {
    // Todo holds the odd ids, In progress the even ones.
    const loaded = await ticketsProject(spread(60, ["Todo", "In progress"]));
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    for (let turn = 0; turn < 10; turn++) await arrow("down");
    expect(cursorId(setup.captureCharFrame())).toBe(21);
    const scrolled = await wheel(setup, "Todo", "up", 10);
    expect(columnsOf(scrolled, ["Todo"])[0]?.[0]).toBe(1);
    expect(scrolled).not.toContain("› #");

    const frame = await arrow("right");
    expect(cursorId(frame)).toBe(12);
    expect(columnsOf(frame, ["In progress"])[0]?.[0]).toBe(2);
  });

  test("a move across an empty column keeps the height on screen into a column scrolled on its own", async () => {
    // Todo holds the odd ids, Done the even ones; In progress between them is empty.
    const loaded = await ticketsProject(spread(40, ["Todo", "Done"]));
    const { arrow, setup } = await mountTickets(mount, loaded, { width: 120, height: 20 });
    await arrow("down");
    await arrow("down");
    expect(cursorId(setup.captureCharFrame())).toBe(5);
    expect(columnsOf(await wheel(setup, "Done", "down", 5), ["Done"])[0]?.[0]).toBe(12);

    expect(await arrow("right")).toContain("› No tickets");
    const frame = await arrow("right");
    expect(cursorId(frame)).toBe(16);
    expect(columnsOf(frame, ["Done"])[0]?.[0]).toBe(12);
  });

  test("at 60 columns wide, the side marks and the sideways wheel scroll the columns", async () => {
    const loaded = await ticketsProject(spread(8, BOARD_STATUSES));
    const { app } = loaded;
    const { click, setup } = await mountTickets(mount, loaded, { width: 60 });
    let frame = await click("»");
    expect(headerLine(frame, "In progress")).toMatch(/│ « ◐ In progress .* Done .*»│$/);
    frame = await click("»");
    expect(headerLine(frame, "Done")).toMatch(/│ « ● Done .* Won't do +2 {2}│$/);
    frame = await click("«");
    expect(headerLine(frame, "In progress")).toMatch(/◐ In progress .* Done /);
    frame = await wheel(setup, "Done", "left");
    expect(headerLine(frame, "Todo")).toMatch(/│ {3}○ Todo .* In progress .*»│$/);
    frame = await wheel(setup, "Todo", "right");
    expect(headerLine(frame, "In progress")).toMatch(/│ « ◐ In progress/);
    // Scrolling sideways moves no cursor.
    expect(selectedId(app)).toBeNull();
    expect(frame).not.toContain("› #");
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
      "up  Card up",
      "down  Card down",
      "left  Column left",
      "right  Column right",
      "pageup  Page up",
      "pagedown  Page down",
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
    const all = boxRows(setup.captureCharFrame(), "Commands");
    expect(all.some((row) => row.includes("Open ticket"))).toBe(true);
  });
});
