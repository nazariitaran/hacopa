import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import { deleteMilestone } from "../../../src/service/milestones.ts";
import { openProject } from "../../../src/service/projects.ts";
import { atCursor, CURSOR, cursorLine, cursorRow, tabToField, unmark } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, topKind } from "../state/helpers.ts";
import { cellColours, columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  boardCursor,
  cliJson,
  columnsOf,
  idArg,
  idOf,
  mountTickets,
  runElsewhere,
  spread,
  ticketsProject,
  until,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

// Zeta comes first, so milestone order is not the alphabet's.
const MILESTONES = ["Zeta", "Alpha"];

const TICKETS: readonly NewTicket[] = [
  { title: "Ticket 1", status: "To do", milestone: "Alpha" },
  { title: "Ticket 2", status: "To do" },
  { title: "Ticket 3", status: "In progress", milestone: "Zeta" },
  { title: "Ticket 4", status: "To do", milestone: "Alpha" },
  { title: "Ticket 5", status: "Done" },
];

function project() {
  return ticketsProject(TICKETS, [], MILESTONES);
}

async function shown(loaded: LoadedApp, id: number): Promise<TicketRecord> {
  return (await cliJson(loaded, ["ticket", "show", String(id)])) as TicketRecord;
}

/** Runs `work` against the project through a connection of its own, as another hacopa would. */
async function elsewhere(
  loaded: LoadedApp,
  work: (handle: LoadedApp["handle"]) => Promise<unknown>,
) {
  const other = await openProject(
    { id: loaded.fixture.id, name: loaded.fixture.name, folders: [] },
    loaded.fixture.env,
  );
  try {
    await work(other);
  } finally {
    await other.close();
  }
}

describe("the form", () => {
  /** The row of the form's Milestone label, told from the header's Milestones tab. */
  function labelRow(frame: string): number {
    return lines(frame).findIndex((line) => /Milestone {2,}/.test(line));
  }

  /** The form on ticket `id`, opened by `e` from the table, with focus on its Milestone select. */
  async function milestoneField(
    loaded: LoadedApp,
    id: number,
    size: { width?: number; height?: number } = {},
  ) {
    const mounted = await mountTickets(mount, loaded, { view: "table", ...size });
    const { setup } = mounted;
    await step(setup, () => loaded.app.actions.selectTicket(id));
    await mounted.press("e");
    expect(topKind(loaded)).toBe("ticket-form");
    const frame = await tabToField(setup, "Milestone");
    const save = async () => {
      await mounted.press("s", { ctrl: true });
      return until(setup, () => topKind(loaded) !== "ticket-form");
    };
    return { ...mounted, frame, save };
  }

  test("an edit opens on the ticket's milestone; choosing another changes it", async () => {
    const loaded = await project();
    const id = loaded.ids[0] ?? -1;
    const form = await milestoneField(loaded, id);
    const line = lineWith(form.frame, "Alpha");
    expect(rowOf(form.frame, "Alpha")).toBe(labelRow(form.frame));
    expect(line).not.toContain("Zeta");

    const open = await form.enter();
    const below = lines(open).slice(labelRow(open) + 1);
    // None first, then the milestones in order, the cursor on the ticket's.
    // The list covers the value's cells, and the rail's labels stay beside it.
    const value = columnOf(lines(form.frame)[labelRow(form.frame)] ?? "", "Alpha");
    expect(below.slice(0, 3).map((each) => unmark(each.slice(value)).trim())).toEqual([
      "None",
      "Zeta",
      "Alpha",
    ]);
    expect(columnOf(cursorLine(open), CURSOR)).toBe(value);
    expect(atCursor(open)).toBe("Alpha");
    await form.arrow("up");
    await form.enter();
    await form.save();
    expect((await shown(loaded, id)).milestone).toBe("Zeta");
    expect(loaded.app.getState().project?.tickets.find((each) => each.id === id)?.milestone).toBe(
      "Zeta",
    );
  });

  test("None clears the milestone", async () => {
    const loaded = await project();
    const id = loaded.ids[0] ?? -1;
    const form = await milestoneField(loaded, id);
    await form.enter();
    await form.arrow("up");
    await form.arrow("up");
    await form.enter();
    await form.save();
    expect((await shown(loaded, id)).milestone).toBeNull();
  });

  test("a ticket with none opens on None, and a milestone set from there is stored", async () => {
    const loaded = await project();
    const id = loaded.ids[1] ?? -1;
    const form = await milestoneField(loaded, id);
    expect(rowOf(form.frame, "None")).toBe(labelRow(form.frame));
    await form.enter();
    await form.arrow("down");
    await form.arrow("down");
    await form.enter();
    await form.save();
    expect((await shown(loaded, id)).milestone).toBe("Alpha");
  });

  test("a milestone deleted elsewhere is refused under the field, and nothing is written", async () => {
    const loaded = await project();
    const id = loaded.ids[1] ?? -1;
    const form = await milestoneField(loaded, id);
    await form.enter();
    await form.arrow("down");
    await form.enter();
    await elsewhere(loaded, async (other) =>
      deleteMilestone(other, await idOf(other, "milestone", "Zeta")),
    );
    await form.press("s", { ctrl: true });
    const frame = await until(form.setup, () =>
      form.setup.captureCharFrame().includes('no milestone is named "Zeta"'),
    );
    expect(rowOf(frame, 'no milestone is named "Zeta"')).toBe(labelRow(frame) + 1);
    expect(topKind(loaded)).toBe("ticket-form");
    expect((await shown(loaded, id)).milestone).toBeNull();
  });

  test("at 80x24 with ten milestones, the open list shows every one under the field", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => `Milestone ${i + 1}`);
    const loaded = await ticketsProject(
      [{ title: "Ticket 1", status: "Done", milestone: "Milestone 10" }],
      [],
      ten,
    );
    const id = loaded.ids[0] ?? -1;
    const form = await milestoneField(loaded, id, { width: 80, height: 24 });
    // The list scrolls to its cursor once its rows are measured, on the frame after it opens.
    await act(async () => form.setup.mockInput.pressEnter());
    await act(async () => form.setup.renderOnce());
    let frame = await step(form.setup);
    const field = lines(frame).findIndex(
      (line) => line.includes("Milestone 10") && line.includes("▾"),
    );
    expect(atCursor(frame)).toMatch(/^Milestone 10( |$)/);
    expect(cursorRow(frame)).toBe(field + 11);
    const names = ["None", ...ten];
    for (let up = 1; up <= 10; up++) {
      frame = await form.arrow("up");
      const row = cursorRow(frame);
      expect({ up, line: atCursor(frame) }).toEqual({
        up,
        line: expect.stringMatching(new RegExp(`^${names[10 - up]}( |$)`)),
      });
      expect(row).toBe(field + 11 - up);
    }
    await form.arrow("down");
    await form.arrow("down");
    await form.enter();
    await form.save();
    expect((await shown(loaded, id)).milestone).toBe("Milestone 2");
  });

  test("at 80x24 with thirty milestones, the open list fills the rows below and scrolls", async () => {
    const thirty = Array.from({ length: 30 }, (_, i) => `Milestone ${i + 1}`);
    const loaded = await ticketsProject(
      [{ title: "Ticket 1", status: "Done", milestone: "Milestone 30" }],
      [],
      thirty,
    );
    const id = loaded.ids[0] ?? -1;
    const form = await milestoneField(loaded, id, { width: 80, height: 24 });
    await act(async () => form.setup.mockInput.pressEnter());
    await act(async () => form.setup.renderOnce());
    let frame = await step(form.setup);
    const field = lines(frame).findIndex(
      (line) => line.includes("Milestone 30") && line.includes("▾"),
    );
    const last = cursorRow(frame);
    expect(atCursor(frame)).toMatch(/^Milestone 30( |$)/);
    expect(last).toBeGreaterThan(field + 6);
    const names = ["None", ...thirty];
    for (let up = 1; up <= 30; up++) {
      frame = await form.arrow("up");
      const row = cursorRow(frame);
      expect({ up, line: atCursor(frame) }).toEqual({
        up,
        line: expect.stringMatching(new RegExp(`^${names[30 - up]}( |$)`)),
      });
      expect(row).toBeGreaterThan(field);
      expect(row).toBeLessThanOrEqual(last);
    }
    await form.arrow("down");
    await form.enter();
    await form.save();
    expect((await shown(loaded, id)).milestone).toBe("Milestone 1");
  });
});

describe("the detail", () => {
  test("has a Milestone row after Status when the ticket has one", async () => {
    const loaded = await project();
    const { app } = loaded;
    const mounted = await mountTickets(mount, loaded, { view: "table" });
    await step(mounted.setup, () => app.actions.selectTicket(loaded.ids[0] ?? -1));
    const frame = await mounted.enter();
    expect(rowOf(frame, "Milestone ")).toBe(rowOf(frame, "Status") + 1);
    expect(lineWith(frame, "Milestone ")).toMatch(/Milestone +Alpha/);

    await mounted.pressEscape();
    await step(mounted.setup, () => app.actions.selectTicket(loaded.ids[1] ?? -1));
    const none = await mounted.enter();
    expect(none).not.toContain("Milestone ");
  });
});

describe("the board card", () => {
  test("shows the milestone's icon and name on a line of its own in muted, only when there is one", async () => {
    const loaded = await project();
    const { setup } = await mountTickets(mount, loaded);
    const frame = setup.captureCharFrame();
    const [one, two, , four] = loaded.ids.map((id) => rowOf(frame, `#${id} `));
    // Ticket 1's card has a milestone line (4 rows), so ticket 2's starts four lines below it;
    // ticket 2's has no tags, assignee or milestone (3 rows), so ticket 4's starts three below.
    expect(two).toBe((one ?? 0) + 4);
    expect(four).toBe((two ?? 0) + 3);
    expect(lines(frame)[(one ?? 0) + 1]).toContain("⚑ Alpha");
    expect(lines(frame)[(two ?? 0) + 1]).not.toContain("⚑");
    expect(frame.split("⚑").length - 1).toBe(3);

    const line = lines(frame)[(one ?? 0) + 1] ?? "";
    const from = columnOf(line, "⚑ Alpha");
    const cells = cellColours(setup.captureSpans(), (one ?? 0) + 1).slice(from, from + 7);
    expect(cells.map((cell) => cell.char).join("")).toBe("⚑ Alpha");
    expect(new Set(cells.filter((cell) => cell.char !== " ").map((cell) => cell.fg))).toEqual(
      new Set([DARK.colours.mutedText]),
    );
  });

  test("the Nerd Font set draws the codicon milestone", async () => {
    const loaded = await project();
    const { app } = loaded;
    const { setup } = await mountTickets(mount, loaded);
    const frame = await step(setup, () => app.actions.setUserSetting("icons", "nerd-font"));
    expect(frame).toContain(" Alpha");
  });

  test("a column of cards with and without a milestone keeps the cursor's card whole on screen", async () => {
    const tickets = Array.from({ length: 30 }, (_, index) => ({
      title: `Ticket ${index + 1}`,
      status: "To do",
      ...(index % 3 === 0 ? {} : { milestone: "Alpha" }),
    }));
    const loaded = await ticketsProject(tickets, [], ["Alpha"]);
    const { arrow, setup } = await mountTickets(mount, loaded, { height: 30 });
    const ids = loaded.ids;
    for (let at = 1; at < ids.length; at++) {
      const frame = await arrow("down");
      const id = ids[at] ?? -1;
      expect(boardCursor(setup)).toBe(id);
      const row = rowOf(frame, `#${id} `);
      const height = at % 3 === 0 ? 3 : 4;
      const all = lines(frame);
      expect(all[row - 1]).toContain("│┌");
      expect(all[row + height - 2]).toContain("│└");
      if (height === 4) expect(all[row + 1]).toContain("⚑ Alpha");
    }
    // Back up to the top, the first card shown each time the cursor reaches it.
    for (let at = ids.length - 2; at >= 0; at--) await arrow("up");
    expect(columnsOf(setup.captureCharFrame(), ["To do"])[0]?.[0]).toBe(ids[0]);
  });

  /** Card `id` is drawn whole: its top border, its lines and its bottom border. */
  function expectWhole(frame: string, id: number, height: number): void {
    const row = rowOf(frame, `#${id} `);
    const all = lines(frame);
    expect(all[row - 1]).toContain("│┌");
    expect(all[row + height - 2]).toContain("│└");
  }

  test("the cursor's card stays whole on screen when it gains a milestone through a save", async () => {
    const loaded = await ticketsProject(spread(12, ["To do"]), [], ["Alpha"]);
    const { app } = loaded;
    // Height 26 -> room 17; with 1 below cue -> budget 16 -> 5 plain cards (15 rows) fit.
    const { setup } = await mountTickets(mount, loaded, { height: 26 });
    const id = loaded.ids[4] ?? -1;
    const before = await step(setup, () => app.actions.selectTicket(id));
    expect(columnsOf(before, ["To do"])[0]?.at(-1)).toBe(id);

    const frame = await step(setup, () => app.actions.updateTicket(id, { milestone: "Alpha" }));
    expect(boardCursor(setup)).toBe(id);
    expectWhole(frame, id, 4);
    expect(columnsOf(frame, ["To do"])[0]?.at(-1)).toBe(id);
  });

  test("the cursor's card stays whole on screen when the cards above it gain a milestone elsewhere", async () => {
    const loaded = await ticketsProject(spread(12, ["To do"]), [], ["Alpha"]);
    const { app, ids } = loaded;
    const mounted = await mountTickets(mount, loaded, { height: 26 });
    const id = ids[4] ?? -1;
    await step(mounted.setup, () => app.actions.selectTicket(id));
    for (const above of ids.slice(0, 2)) {
      await runElsewhere(loaded, ["ticket", "update", String(above), "--milestone", "Alpha"]);
    }
    const frame = await mounted.refresh();
    expect(boardCursor(mounted.setup)).toBe(id);
    expectWhole(frame, id, 3);
    await mounted.enter();
    expect(app.getState().screens.at(-1)?.ticketId).toBe(id);
  });

  test("left and right land on the card on the same screen line, and back on the card left", async () => {
    const loaded = await ticketsProject(
      [
        ...spread(8, ["To do"]),
        ...spread(8, ["In progress"]).map((each) => ({ ...each, milestone: "Alpha" })),
      ],
      [],
      ["Alpha"],
    );
    const { app, ids } = loaded;
    // Height 26 -> room 17, budget 16: To do shows 5 plain cards (3 rows each), In progress shows 4 milestone cards (4 rows each).
    const { arrow, setup } = await mountTickets(mount, loaded, { height: 26 });
    const start = ids[4] ?? -1;
    const before = await step(setup, () => app.actions.selectTicket(start));
    const shownBefore = columnsOf(before, ["To do", "In progress"]);
    expect(shownBefore[0]?.at(-1)).toBe(start);

    const right = await arrow("right");
    const landed = ids[11] ?? -1;
    expect(boardCursor(setup)).toBe(landed);
    // No scroll: the card covering the line the cursor was on is shown.
    expect(columnsOf(right, ["To do", "In progress"])[1]).toEqual(shownBefore[1]);
    const row = rowOf(before, `#${start} `);
    const landedRow = rowOf(right, `#${landed} `);
    expect(landedRow).toBeLessThanOrEqual(row);
    expect(landedRow + 3).toBeGreaterThan(row);

    await arrow("left");
    expect(boardCursor(setup)).toBe(start);
  });
});

describe("the table", () => {
  const ROW = /^\s+(\d+) (Ticket \d+)/;

  function rowIds(frame: string): number[] {
    return lines(frame).flatMap((line) => {
      const id = ROW.exec(unmark(line))?.[1];
      return id === undefined ? [] : [Number(id)];
    });
  }

  test("has a Milestone column after Status, empty for none", async () => {
    const loaded = await project();
    const { setup } = await mountTickets(mount, loaded, { view: "table" });
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, " Title ")).toMatch(/ Status +Milestone +Updated$/);
    const header = lineWith(frame, " Title ");
    const at = columnOf(header, "Milestone");
    const cell = (title: string) =>
      [...lineWith(frame, title)]
        .slice(at, at + "Milestone".length)
        .join("")
        .trim();
    expect(cell("Ticket 1")).toBe("Alpha");
    expect(cell("Ticket 2")).toBe("");
    expect(cell("Ticket 3")).toBe("Zeta");
  });

  test("sorts by milestone order with none last, either way round", async () => {
    const loaded = await project();
    const { app } = loaded;
    const { click, setup } = await mountTickets(mount, loaded, { view: "table" });
    const [one = -1, two = -1, three = -1, four = -1, five = -1] = loaded.ids;
    const header = () => rowOf(setup.captureCharFrame(), " Title ");
    const ascending = await click("Milestone", header());
    expect(app.getState().ticketTable.sort).toEqual({
      column: "milestone",
      direction: "ascending",
    });
    expect(rowIds(ascending)).toEqual([three, one, four, two, five]);
    expect(lineWith(ascending, " Title ")).toMatch(/Milestone ↑/);
    const descending = await click("Milestone", header());
    expect(rowIds(descending)).toEqual([one, four, three, two, five]);
    expect(lineWith(descending, " Title ")).toMatch(/Milestone ↓/);
  });

  test("the filter matches a milestone's name, ignoring case", async () => {
    const loaded = await project();
    const { press, setup } = await mountTickets(mount, loaded, { view: "table" });
    await press("/");
    const frame = await step(setup, () => setup.mockInput.typeText("ZET"));
    const [one = -1, , three = -1, four = -1] = loaded.ids;
    expect(rowIds(frame)).toEqual([three]);
    expect(lineWith(frame, "Filter")).toContain("1 of 5 tickets");
    const alpha = await step(setup, () => {
      for (let i = 0; i < 3; i++) setup.mockInput.pressBackspace();
      setup.mockInput.typeText("alp");
    });
    expect(rowIds(alpha)).toEqual([one, four]);
  });
});

describe("a refresh after a write elsewhere", () => {
  test("shows the CLI's changes in the counts and in every view", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1, two = -1, , four = -1] = loaded.ids;
    const mounted = await mountTickets(mount, loaded);
    await runElsewhere(loaded, ["ticket", "update", String(one), "--status", "Done"]);
    await runElsewhere(loaded, ["ticket", "delete", String(four)]);
    await runElsewhere(loaded, ["ticket", "update", String(two), "--milestone", "zeta"]);
    await runElsewhere(loaded, [
      "milestone",
      "rename",
      await idArg(loaded, "milestone", "Alpha"),
      "Alef",
    ]);

    const board = await mounted.refresh();
    const alpha = app.getState().project?.milestones.find((each) => each.id === 2);
    expect([alpha?.name, alpha?.tickets, alpha?.complete]).toEqual(["Alef", 1, 1]);
    const zeta = app.getState().project?.milestones.find((each) => each.id === 1);
    expect([zeta?.tickets, zeta?.complete]).toEqual([2, 0]);
    expect(lines(board)[rowOf(board, `#${one} `) + 1]).toContain("⚑ Alef");
    expect(lines(board)[rowOf(board, `#${two} `) + 1]).toContain("⚑ Zeta");
    expect(board).not.toContain("Alpha");

    const table = await step(mounted.setup, () => app.actions.showTicketsView("table"));
    expect(lineWith(table, "Ticket 2")).toContain("Zeta");
    await step(mounted.setup, () => app.actions.selectTicket(one));
    const detail = await mounted.enter();
    expect(lineWith(detail, "Milestone ")).toMatch(/Milestone +Alef/);
  });
});
