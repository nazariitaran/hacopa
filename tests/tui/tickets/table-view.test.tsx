import { afterEach, describe, expect, test } from "bun:test";
import { DARK } from "../../../src/core/themes/dark.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import type { TicketTableState } from "../../../src/tui/state/ticket-table.ts";
import { footerOf } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { cellColours, columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  type AddedStatus,
  cliJson,
  cliRankOrder,
  mountTickets,
  rankOrder,
  runElsewhere,
  selectedId,
  type TicketsProject,
  ticketsProject,
  viewOf,
  WONT_DO,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const ROW = /^│[ ›✦]+(\d+) (Ticket \d+)/;

/** The ids of the table's rows, top to bottom. */
function rowIds(frame: string): number[] {
  return lines(frame).flatMap((line) => {
    const id = ROW.exec(line)?.[1];
    return id === undefined ? [] : [Number(id)];
  });
}

/** The id on the cursor's row. */
function cursorId(frame: string): number {
  return Number(/›[\s✦]+(\d+) Ticket/.exec(frame)?.[1] ?? -1);
}

function headerOf(frame: string): string {
  return lineWith(frame, " Title ");
}

function filterLine(frame: string): string {
  return lineWith(frame, "Filter");
}

function ticketsOf(loaded: TicketsProject): readonly TicketRecord[] {
  return loaded.app.getState().project?.tickets ?? [];
}

/** Eight tickets over the statuses and Won't do, some with tags and an assignee. */
const EIGHT: readonly NewTicket[] = [
  { title: "Ticket 1", status: "Done", tags: ["docs"] },
  { title: "Ticket 2", status: "To do", tags: ["cli"], assignee: "ada" },
  { title: "Ticket 3", status: "In progress", tags: ["tui", "docs"] },
  { title: "Ticket 4", status: "Backlog", assignee: "grace" },
  { title: "Ticket 5", status: "To do", tags: ["tui"] },
  { title: "Ticket 6", status: "In progress", assignee: "ada" },
  { title: "Ticket 7", status: "Won't do" },
  { title: "Ticket 8", status: "Done", tags: ["cli"] },
];

async function mountTable(
  loaded: TicketsProject,
  options: { width?: number; height?: number } = {},
) {
  const mounted = await mountTickets(mount, loaded, { view: "table", ...options });
  const { setup } = mounted;
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  return { ...mounted, type };
}

describe("the table view", () => {
  test("lists every ticket in rank order by default, as `hacopa ticket list --json` does", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { ids, app } = loaded;
    await cliJson(loaded, ["ticket", "move", String(ids[5]), "--top"]);
    await cliJson(loaded, ["ticket", "move", String(ids[0]), "--after", String(ids[6])]);
    expect(await app.actions.refresh()).toBe(true);
    const { setup } = await mountTable(loaded);
    const frame = setup.captureCharFrame();
    const listed = await cliRankOrder(loaded);
    expect(listed).not.toEqual([...ids].sort((a, b) => a - b));
    expect(rowIds(frame)).toEqual(listed);
    // EIGHT has no milestones, so Milestone is hidden.
    expect(headerOf(frame)).toMatch(/^│ +# Title +Status +Tags +Assignee +Updated +│$/);
    expect(filterLine(frame)).toContain("8 tickets");
  });

  test("shows each non-empty column: id, title, status, tags, assignee and date-only updated", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { setup } = await mountTable(loaded);
    const frame = setup.captureCharFrame();
    const [ticket] = ticketsOf(loaded).filter((each) => each.title === "Ticket 3");
    const time = new Date(ticket?.updated ?? "");
    const date = `${time.getFullYear()}-${String(time.getMonth() + 1).padStart(2, "0")}-${String(time.getDate()).padStart(2, "0")}`;
    expect(lineWith(frame, "Ticket 3")).toMatch(
      new RegExp(`Ticket 3 +◐ In progress +docs, tui +${date}`),
    );
    expect(lineWith(frame, "Ticket 3")).not.toMatch(/\d{4}-\d\d-\d\d \d\d:\d\d/);
    expect(lineWith(frame, "Ticket 2")).toMatch(/Ticket 2 +○ To do +cli +ada /);

    const row = rowOf(frame, "Ticket 3");
    const status = columnOf(lineWith(frame, "Ticket 3"), "In progress");
    const cell = cellColours(setup.captureSpans(), row)[status];
    expect(cell?.fg).toBe(DARK.colours.statusStarted);
  });

  test("sort by status, then by updated: the rows are in that order and the header marks the sort", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    // Edited one after another, so each is the latest change in turn.
    for (const index of [4, 0, 6]) {
      await Bun.sleep(2);
      await app.actions.updateTicket(ids[index] ?? -1, { assignee: "linus" });
    }
    const { press, click, setup } = await mountTable(loaded);
    const tickets = ticketsOf(loaded);
    const statuses = app.getState().project?.statuses.map((status) => status.name) ?? [];
    const inStatusOrder = statuses.flatMap((status) =>
      tickets.filter((ticket) => ticket.status === status).map((ticket) => ticket.id),
    );

    await press("o");
    await press("o");
    const byStatus = await press("o");
    expect(app.getState().ticketTable.sort).toEqual({ column: "status", direction: "ascending" });
    expect(rowIds(byStatus)).toEqual(inStatusOrder);
    expect(headerOf(byStatus)).toMatch(/Status +↑ Tags/);

    const byUpdated = await click("Updated", rowOf(byStatus, " Title "));
    expect(app.getState().ticketTable.sort).toEqual({ column: "updated", direction: "descending" });
    const latest = [...tickets].sort((a, b) => Date.parse(b.updated) - Date.parse(a.updated));
    expect(rowIds(byUpdated)).toEqual(latest.map((ticket) => ticket.id));
    expect(rowIds(byUpdated).slice(0, 3)).toEqual([ids[6], ids[0], ids[4]].map(Number));
    expect(headerOf(byUpdated)).toMatch(/Updated +↓ ? {2}│$/);
    expect(headerOf(byUpdated)).not.toContain("↑");
    expect(setup.captureCharFrame()).toBe(byUpdated);
  });

  test("a click on the sorted column's header turns it round; the sort key steps back to rank order", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { press, click } = await mountTable(loaded);
    const header = (frame: string) => rowOf(frame, " Title ");
    const first = await click("Title", 3);
    expect(rowIds(first)).toEqual(ids);
    expect(headerOf(first)).toMatch(/Title +↑/);
    const second = await click("Title", header(first));
    expect(rowIds(second)).toEqual([...ids].reverse());
    expect(headerOf(second)).toMatch(/Title +↓/);

    expect(rowIds(await press("O"))).toEqual(ids);
    expect(app.getState().ticketTable.sort).toEqual({ column: "title", direction: "ascending" });
    await press("o", { shift: true });
    expect(app.getState().ticketTable.sort).toEqual({ column: "title", direction: "descending" });

    for (let turn = 0; turn < 4; turn++) await press("o");
    expect(app.getState().ticketTable.sort?.column).toBe("updated");
    const rank = await press("o");
    expect(app.getState().ticketTable.sort).toBeNull();
    expect(rowIds(rank)).toEqual(rankOrder(app));
    expect(headerOf(rank)).not.toMatch(/[↑↓]/);
    // Rank order has no other way round.
    await press("O");
    expect(app.getState().ticketTable.sort).toBeNull();
  });

  test("a sort keeps the selection on its ticket", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { arrow, press } = await mountTable(loaded);
    await arrow("down");
    await arrow("down");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    await press("o");
    const frame = await press("O");
    expect(app.getState().ticketTable.sort).toEqual({ column: "id", direction: "descending" });
    expect(rowIds(frame)).toEqual([...ids].reverse());
    expect(cursorId(frame)).toBe(ids[2] ?? -1);
    expect(selectedId(app)).toBe(ids[2] ?? -1);
  });
});

describe("the filter", () => {
  test("a filter that matches one tag shows only that tag's tickets, and the count says so", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { press, type } = await mountTable(loaded);
    await press("/");
    const frame = await type("docs");
    const tagged = ticketsOf(loaded).filter((ticket) => ticket.tags.includes("docs"));
    expect(tagged).toHaveLength(2);
    expect(rowIds(frame)).toEqual(tagged.map((ticket) => ticket.id));
    expect(filterLine(frame)).toMatch(/^│ Filter ┃docs +2 of 8 tickets │$/);
  });

  test("every word must match the title, a tag or the assignee, ignoring case", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { ids } = loaded;
    const { press, type } = await mountTable(loaded);
    await press("/");
    const frame = await type("ADA cli");
    expect(rowIds(frame)).toEqual([ids[1] ?? -1]);
    expect(filterLine(frame)).toContain("1 of 8 tickets");
    const none = await type("x");
    expect(rowIds(none)).toEqual([]);
    expect(none).toContain("No ticket matches the filter");
    expect(filterLine(none)).toContain("0 of 8 tickets");
  });

  test("a filter that hides the selected ticket moves the selection to the first row shown", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { arrow, press, type } = await mountTable(loaded);
    await arrow("down");
    await arrow("down");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    await press("/");
    // Ticket 3 has the tag tui too, so it stays.
    const kept = await type("tu");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(cursorId(kept)).toBe(ids[2] ?? -1);
    const hidden = await type("i ticket 5");
    expect(rowIds(hidden)).toEqual([ids[4] ?? -1]);
    expect(selectedId(app)).toBe(ids[4] ?? -1);
    expect(cursorId(hidden)).toBe(ids[4] ?? -1);
  });

  test("in the table's order, the first row shown is the one the selection moves to", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { press, type } = await mountTable(loaded);
    await press("o");
    await press("O");
    await press("END");
    expect(selectedId(app)).toBe(ids[0] ?? -1);
    await press("/");
    // Rank order would put the cursor on Ticket 2, the shown ticket next after Ticket 1.
    const frame = await type("cli");
    expect(rowIds(frame)).toEqual([ids[7] ?? -1, ids[1] ?? -1]);
    expect(selectedId(app)).toBe(ids[7] ?? -1);
    expect(cursorId(frame)).toBe(ids[7] ?? -1);
  });

  test("a filter that shows no row leaves the selection, which is back when the filter is cleared", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { arrow, press, type, enter, pressEscape } = await mountTable(loaded);
    await arrow("down");
    await arrow("down");
    await press("/");
    const none = await type("zzz");
    expect(rowIds(none)).toEqual([]);
    expect(selectedId(app)).toBe(ids[2] ?? -1);

    const left = await pressEscape();
    expect(app.getState().ticketTable.filter).toBe("zzz");
    expect(footerOf(left)).toContain("/ Filter");
    await enter();
    expect(app.getState().notice).toBeNull();
    expect(app.getState().screens).toHaveLength(1);

    await press("/");
    const cleared = await type("\b\b\b");
    expect(app.getState().ticketTable.filter).toBe("");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(cursorId(cleared)).toBe(ids[2] ?? -1);
  });

  test("a refresh after another process edits the selected ticket out of the filter selects the first row shown", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { press, type, pressEscape, refresh } = await mountTable(loaded);
    await press("o");
    await press("O");
    await press("/");
    await type("tui");
    await pressEscape();
    const shown = rowIds(await press("END"));
    expect(shown).toEqual([ids[4] ?? -1, ids[2] ?? -1]);
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    await runElsewhere(loaded, ["ticket", "update", String(ids[2]), "--remove-tag", "tui"]);
    await runElsewhere(loaded, ["ticket", "update", String(ids[6]), "--add-tag", "tui"]);
    const frame = await refresh();
    // Rank order would put the cursor on Ticket 5, the shown ticket next after Ticket 3.
    expect(rowIds(frame)).toEqual([ids[6] ?? -1, ids[4] ?? -1]);
    expect(selectedId(app)).toBe(ids[6] ?? -1);
    expect(cursorId(frame)).toBe(ids[6] ?? -1);
  });

  test("a refresh that deletes the selected ticket leaves the choice to the page", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { press, type, pressEscape, refresh, arrow } = await mountTable(loaded);
    await press("/");
    await type("docs");
    await pressEscape();
    await arrow("down");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    await runElsewhere(loaded, ["ticket", "delete", String(ids[2])]);
    await refresh();
    expect(selectedId(app)).toBe(ids[3] ?? -1);
  });

  test("a sorted Status, Milestone or Assignee header keeps its whole title beside the sort mark", async () => {
    const withMilestone = EIGHT.map((each, i) =>
      i === 0 ? { ...each, milestone: "Alpha" } : each,
    );
    const loaded = await ticketsProject(withMilestone, [WONT_DO], ["Alpha"]);
    const { press } = await mountTable(loaded);
    await press("o");
    await press("o");
    expect(headerOf(await press("o"))).toMatch(/ Status +↑ /);
    expect(headerOf(await press("o"))).toMatch(/ Milestone ↑ /);
    await press("o");
    expect(headerOf(await press("o"))).toMatch(/ Assignee ↑ /);
  });

  test("while the field has focus, typed letters go into it and up and down move the table's cursor", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { press, type, arrow } = await mountTable(loaded);
    await press("/");
    const typed = await type("o1q/");
    expect(filterLine(typed)).toContain("Filter ┃o1q/");
    expect(app.getState().ticketTable).toEqual({ sort: null, filter: "o1q/" });
    expect(viewOf(app)).toBe("table");
    expect(app.getState().screens).toHaveLength(1);

    await type("\b\b\b\b");
    const t = await type("t");
    expect(rowIds(t)).toEqual(ids);
    await arrow("down");
    const down = await arrow("down");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(cursorId(down)).toBe(ids[2] ?? -1);
    await arrow("up");
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    await arrow("up");
    await arrow("up");
    expect(selectedId(app)).toBe(ids[0] ?? -1);
    expect(filterLine(await arrow("down"))).toContain("Filter ┃t ");
  });

  test("escape leaves the field and keeps the filter; a second escape clears it", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app } = loaded;
    const { press, type, pressEscape, arrow } = await mountTable(loaded);
    await press("/");
    await type("tui");
    const left = await pressEscape();
    expect(app.getState().ticketTable.filter).toBe("tui");
    expect(rowIds(left)).toHaveLength(2);
    // The table has focus again: a letter is a command, not text.
    await press("o");
    expect(app.getState().ticketTable).toEqual({
      sort: { column: "id", direction: "ascending" },
      filter: "tui",
    });
    await arrow("down");
    const cleared = await pressEscape();
    expect(app.getState().ticketTable.filter).toBe("");
    expect(rowIds(cleared)).toHaveLength(8);
    expect(filterLine(cleared)).toContain("/ title, tags, milestone, assignee");
    await pressEscape();
    expect(app.getState().ticketTable.filter).toBe("");
    expect(viewOf(app)).toBe("table");
  });

  test("enter in the field gives focus back to the table, where enter opens the ticket", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { press, type, enter } = await mountTable(loaded);
    await press("/");
    await type("grace");
    await enter();
    expect(app.getState().notice).toBeNull();
    const opened = await enter();
    expect(opened).toContain(`#${ids[3]} Ticket 4`);
    expect(app.getState().screens.at(-1)?.ticketId).toBe(ids[3] ?? -1);
  });

  test("a click on the field focuses it, and a click on a row gives focus back to the table", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app, ids } = loaded;
    const { click, type, press } = await mountTable(loaded);
    await click("/ title, tags, milestone, assignee");
    await type("ada");
    expect(app.getState().ticketTable.filter).toBe("ada");
    await click("Ticket 6");
    expect(selectedId(app)).toBe(ids[5] ?? -1);
    await press("o");
    expect(app.getState().ticketTable.sort?.column).toBe("id");
  });
});

describe("the sort and the filter", () => {
  test("last through a view switch and through Docs and back", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app } = loaded;
    const { press, type, pressEscape, click } = await mountTable(loaded);
    await press("o");
    await press("o");
    await press("/");
    await type("ada");
    await pressEscape();
    const before: TicketTableState = {
      sort: { column: "title", direction: "ascending" },
      filter: "ada",
    };
    expect(app.getState().ticketTable).toEqual(before);
    const rows = rowIds(await press("o", { shift: true }));
    const after: TicketTableState = {
      ...before,
      sort: { column: "title", direction: "descending" },
    };

    await press("1");
    expect(viewOf(app)).toBe("board");
    const back = await press("2");
    expect(rowIds(back)).toEqual(rows);
    expect(filterLine(back)).toMatch(/Filter │ada +2 of 8 tickets/);
    expect(headerOf(back)).toMatch(/Title +↓/);

    await click("Docs");
    const again = await click("Tickets");
    expect(app.getState().ticketTable).toEqual(after);
    expect(rowIds(again)).toEqual(rows);
    expect(filterLine(again)).toContain("Filter │ada");
  });

  test("hold after a refresh that follows another process's change", async () => {
    const loaded = await ticketsProject(EIGHT, [WONT_DO]);
    const { app } = loaded;
    const { press, type, pressEscape, refresh } = await mountTable(loaded);
    await press("/");
    await type("docs");
    await pressEscape();
    await press("o");
    await runElsewhere(loaded, ["ticket", "create", "--title", "Ticket 9", "--tag", "docs"]);
    const frame = await refresh();
    const tagged = ticketsOf(loaded).filter((ticket) => ticket.tags.includes("docs"));
    expect(tagged).toHaveLength(3);
    expect(rowIds(frame)).toEqual(tagged.map((ticket) => ticket.id).sort((a, b) => a - b));
    expect(filterLine(frame)).toContain("3 of 9 tickets");
    expect(app.getState().ticketTable.filter).toBe("docs");
  });
});

describe("the table view in a narrow terminal", () => {
  const MILESTONE = "Milestone 1: the core and the CLI";
  const READY: AddedStatus = { name: "Ready for review", category: "started" };

  /** More tickets than the screen holds, so the scrollbar takes its column. */
  function longTickets(third: string): NewTicket[] {
    return Array.from({ length: 30 }, (_, index) => ({
      title: `Ticket ${index + 1} with a title longer than its column`,
      status: index === 2 ? third : "Done",
      milestone: MILESTONE,
      ...(index === 1 ? { tags: ["cli", "tui", "docs"], assignee: "ada lovelace the first" } : {}),
    }));
  }
  const DATE = String.raw`\d{4}-\d\d-\d\d`;

  async function narrowTable(width: number, statuses: readonly AddedStatus[] = []) {
    const third = statuses[0]?.name ?? "In progress";
    const loaded = await ticketsProject(longTickets(third), statuses, [MILESTONE]);
    return mountTable(loaded, { width, height: 24 });
  }

  function rowLines(frame: string): string[] {
    return lines(frame).filter((line) => /^│[ ›]+\d+ Ticket/.test(line));
  }

  test("at 80 columns Updated is whole (date only) and Title takes spare width", async () => {
    const { setup } = await narrowTable(80);
    const frame = setup.captureCharFrame();
    expect(headerOf(frame)).toMatch(
      /^│ {5}# Title +Status +Milestone +Tags +Assignee +Updated {4}. │$/,
    );
    expect(lineWith(frame, "ada")).toMatch(new RegExp(`${DATE} . │$`));
    const rows = rowLines(frame);
    expect(rows.length).toBeGreaterThan(10);
    for (const row of rows) expect(row).toMatch(new RegExp(` ${DATE} . │$`));
  });

  test("at 80 columns a long status name is cut with the others, and Updated is whole", async () => {
    const { setup } = await narrowTable(80, [READY]);
    const frame = setup.captureCharFrame();
    expect(headerOf(frame)).toMatch(/ Status +Milestone .+ Updated {4}. │$/);
    expect(lineWith(frame, " 3 Ticket")).toMatch(new RegExp(`◐ Ready.* ${DATE} . │$`));
    for (const row of rowLines(frame)) expect(row).toMatch(new RegExp(` ${DATE} . │$`));
  });

  test("at 69 columns each column shrinks down to its header and the sort mark, and Updated is whole", async () => {
    const { setup, press } = await narrowTable(69, [READY]);
    const frame = setup.captureCharFrame();
    expect(headerOf(frame)).toMatch(
      /^│ {5}# Title {3}Status {3}Milestone {3}Tags {3}Assignee {3}Updated {4}. │$/,
    );
    for (const row of rowLines(frame)) expect(row).toMatch(new RegExp(` ${DATE} . │$`));
    await press("o");
    expect(headerOf(await press("o"))).toMatch(/ Title ↑ Status /);
    expect(headerOf(await press("o"))).toMatch(/ Status ↑ Milestone /);
    expect(headerOf(await press("o"))).toMatch(/ Milestone ↑ Tags /);
    expect(headerOf(await press("o"))).toMatch(/ Tags ↑ Assignee /);
    expect(headerOf(await press("o"))).toMatch(/ Assignee ↑ Updated /);
  });

  test("narrower still, the header and the rows are clipped together at the end", async () => {
    const { setup } = await narrowTable(66);
    const frame = setup.captureCharFrame();
    expect(headerOf(frame)).toMatch(
      /^│ {5}# Title {3}Status {3}Milestone {3}Tags {3}Assignee {3}Updated . │$/,
    );
    expect(lineWith(frame, "ada")).toMatch(/ \d{4}-\d\d . │$/);
  });

  test("at 160 columns Title takes all spare width and empty columns are hidden", async () => {
    const longTitle = "A".repeat(90);
    const loaded = await ticketsProject([
      { title: longTitle, status: "To do", tags: ["ux"] },
      { title: "Second", status: "Done" },
    ]);
    const { setup } = await mountTable(loaded, { width: 160, height: 24 });
    const frame = setup.captureCharFrame();
    const header = headerOf(frame);
    expect(header).toContain("Tags");
    expect(header).not.toContain("Milestone");
    expect(header).not.toContain("Assignee");
    expect(lineWith(frame, longTitle)).toContain(longTitle);
  });

  test("at 80 columns with no milestone, tags or assignee, Title keeps the freed space", async () => {
    const loaded = await ticketsProject([
      { title: "M1-2 CLI skeleton and argument parsing", status: "To do" },
      { title: "M1-4 CLI rank, deps, statuses and tags", status: "Done" },
    ]);
    const { setup } = await mountTable(loaded, { width: 80, height: 24 });
    const frame = setup.captureCharFrame();
    const header = headerOf(frame);
    expect(header).not.toContain("Milestone");
    expect(header).not.toContain("Tags");
    expect(header).not.toContain("Assignee");
    expect(frame).toContain("M1-2 CLI skeleton and argument parsing");
    expect(frame).toContain("M1-4 CLI rank, deps, statuses and tags");
  });

  test("creating a ticket in a long table scrolls the new row into view when the form closes", async () => {
    const loaded = await ticketsProject(
      Array.from({ length: 60 }, (_, index) => ({
        title: `Ticket ${index + 1}`,
        status: "To do",
      })),
    );
    const { press, type, setup } = await mountTable(loaded, { width: 120, height: 24 });
    await press("n");
    await type("Brand new bottom ticket");
    await press("s", { ctrl: true });
    let frame = setup.captureCharFrame();
    for (let tries = 0; tries < 200; tries++) {
      frame = await step(setup, () => Bun.sleep(2));
      if (
        loaded.app.getState().screens.at(-1)?.kind === "tickets" &&
        frame.includes("Brand new bottom ticket")
      ) {
        break;
      }
    }
    expect(loaded.app.getState().screens.at(-1)?.kind).toBe("tickets");
    expect(frame).toContain("Brand new bottom ticket");
    expect(lineWith(frame, "Brand new bottom ticket")).toMatch(/^│ › +61 Brand new bottom ticket/);
  });

  test("editing a ticket so it moves off screen in a sorted table scrolls its new row into view", async () => {
    const loaded = await ticketsProject(
      Array.from({ length: 50 }, (_, index) => ({
        title: `Item ${String(index + 1).padStart(2, "0")}`,
        status: "To do",
      })),
    );
    const { press, type, setup } = await mountTable(loaded, { width: 120, height: 24 });
    // Sort by Title ascending: Item 01 is at row 0.
    await press("o");
    await press("o");
    expect(loaded.app.getState().ticketTable.sort).toEqual({
      column: "title",
      direction: "ascending",
    });
    await press("e");
    // Prefix title with "Zzz " so it sorts to the very bottom (row 49).
    await press("HOME");
    await type("Zzz ");
    await press("s", { ctrl: true });
    let frame = setup.captureCharFrame();
    for (let tries = 0; tries < 200; tries++) {
      frame = await step(setup, () => Bun.sleep(2));
      if (
        loaded.app.getState().screens.at(-1)?.kind === "tickets" &&
        frame.includes("Zzz Item 01")
      ) {
        break;
      }
    }
    expect(frame).toContain("Zzz Item 01");
    expect(lineWith(frame, "Zzz Item 01")).toMatch(/^│ › +1 Zzz Item 01/);
  });
});
