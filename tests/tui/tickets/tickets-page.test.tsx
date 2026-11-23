import { afterEach, describe, expect, test } from "bun:test";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  BOARD_STATUSES,
  cliRankOrder,
  mountTickets,
  rankOrder,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
  viewOf,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Six tickets: Backlog, Todo, In progress, Done, Won't do, then Backlog again. */
const MIXED = spread(6, ["Backlog", ...BOARD_STATUSES]);

/** The row of the view's list that the cursor is on. */
function cursorRow(frame: string): string {
  return lineWith(frame, "› #");
}

/** The view's line: its name, its count and the selected ticket. */
function viewLine(frame: string): string {
  return lineWith(frame, " tickets; selected: ");
}

describe("the Tickets page", () => {
  test("the startup page board opens it on the Board view, its views as tabs", async () => {
    const loaded = await ticketsProject(MIXED);
    const { fixture, log } = loaded;
    const app = createAppStore({ log, env: fixture.env });
    expect(await app.actions.open({ id: fixture.id, name: fixture.name, folders: [] })).toBe(true);
    const { setup } = await mountApp(mount, { app, followLook: true });
    const frame = setup.captureCharFrame();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(viewOf(app)).toBe("board");
    expect(lines(frame)[2]).toMatch(/^│ +Board +Table +Backlog +│$/);
    expect(viewLine(frame)).toContain("Board: 4 tickets; selected: none");
    await app.getState().project?.handle.close();
  });

  test("the views switch by command: 1, 2 and 3, and ] and [ in turn, wrapping", async () => {
    const loaded = await ticketsProject(MIXED);
    const { press, setup } = await mountTickets(mount, loaded);
    const { app } = loaded;
    expect(viewLine(setup.captureCharFrame())).toContain("Board: 4 tickets");
    expect(viewLine(await press("2"))).toContain("Table: 6 tickets");
    expect(viewLine(await press("3"))).toContain("Backlog: 2 tickets");
    expect(viewOf(app)).toBe("backlog");
    expect(viewLine(await press("1"))).toContain("Board: 4 tickets");

    const forward: string[] = [];
    for (let turn = 0; turn < 3; turn++) {
      await press("]");
      forward.push(viewOf(app));
    }
    expect(forward).toEqual(["table", "backlog", "board"]);
    const back: string[] = [];
    for (let turn = 0; turn < 3; turn++) {
      await press("[");
      back.push(viewOf(app));
    }
    expect(back).toEqual(["backlog", "table", "board"]);
  });

  test("a click on a view's tab shows it", async () => {
    const loaded = await ticketsProject(MIXED);
    const { click } = await mountTickets(mount, loaded);
    expect(viewLine(await click("Table"))).toContain("Table: 6 tickets");
    expect(viewOf(loaded.app)).toBe("table");
    expect(viewLine(await click("Backlog"))).toContain("Backlog: 2 tickets");
    expect(viewLine(await click("Board"))).toContain("Board: 4 tickets");
    expect(viewOf(loaded.app)).toBe("board");
  });

  test("help and the palette list its commands", async () => {
    const loaded = await ticketsProject(MIXED);
    const { press, pressEscape, setup } = await mountTickets(mount, loaded, { height: 60 });
    const titles = [
      "Next view",
      "Previous view",
      "Board view",
      "Table view",
      "Backlog view",
      "Open ticket",
    ];
    const help = await press("?");
    for (const title of titles) expect(help).toContain(title);
    await pressEscape();
    await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
    const palette = await step(setup, () => setup.mockInput.typeText("view"));
    for (const title of titles.slice(0, 5)) expect(palette).toContain(title);
  });
});

describe("the selection", () => {
  test("select a ticket, switch view and back: the same ticket is selected", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { press, arrow } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    const frame = await arrow("down");
    const chosen = ids[2];
    expect(selectedId(app)).toBe(chosen ?? -1);
    expect(cursorRow(frame)).toContain(`#${chosen} Ticket 3 (In progress)`);

    // The backlog does not hold it: its cursor is on the next backlog ticket, the selection stays.
    const backlog = await press("3");
    expect(cursorRow(backlog)).toContain(`#${ids[5]} Ticket 6 (Backlog)`);
    expect(viewLine(backlog)).toContain(`selected: #${chosen} Ticket 3`);
    expect(cursorRow(await press("1"))).toContain(`#${chosen} Ticket 3`);

    const back = await press("2");
    expect(selectedId(app)).toBe(chosen ?? -1);
    expect(cursorRow(back)).toContain(`#${chosen} Ticket 3 (In progress)`);
  });

  test("a view that does not hold the selection changes it only when the user moves", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { arrow, setup } = await mountTickets(mount, loaded, { view: "backlog" });
    const shown = await step(setup, () => app.actions.selectTicket(ids[4] ?? -1));
    expect(cursorRow(shown)).toContain(`#${ids[5]} Ticket 6 (Backlog)`);
    expect(selectedId(app)).toBe(ids[4] ?? -1);
    const frame = await arrow("up");
    expect(selectedId(app)).toBe(ids[0] ?? -1);
    expect(cursorRow(frame)).toContain(`#${ids[0]} Ticket 1 (Backlog)`);
  });

  test("survives another page: Docs and back keep the view and the selection", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { press, arrow, click } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    await click("Docs");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs"]);
    await press("2");
    const frame = await click("Tickets");
    expect(viewOf(app)).toBe("table");
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorRow(frame)).toContain(`#${ids[1]} Ticket 2`);
  });

  test("another process deletes the selected ticket: after a refresh the next one in order is selected", async () => {
    const loaded = await ticketsProject(spread(5, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    const [, second, third] = ids;
    expect(selectedId(app)).toBe(second ?? -1);

    await runElsewhere(loaded, ["ticket", "delete", String(second)]);
    await step(setup);
    expect(selectedId(app)).toBe(second ?? -1);

    const frame = await refresh();
    expect(selectedId(app)).toBe(third ?? -1);
    expect(cursorRow(frame)).toContain(`#${third} Ticket 3`);
    expect(frame).not.toContain(`#${second} Ticket 2`);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("with the last ticket in order deleted elsewhere, a refresh selects the one before it", async () => {
    const loaded = await ticketsProject(spread(3, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { press, refresh } = await mountTickets(mount, loaded, { view: "table" });
    await press("END");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    await runElsewhere(loaded, ["ticket", "delete", String(ids[2])]);
    const frame = await refresh();
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorRow(frame)).toContain(`#${ids[1]} Ticket 2`);
  });

  test("a refresh after another process moves the selected ticket keeps it selected", async () => {
    const loaded = await ticketsProject(spread(4, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { arrow, refresh } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    await runElsewhere(loaded, ["ticket", "move", String(ids[1]), "--top"]);
    const frame = await refresh();
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
    expect(rankOrder(app)[0]).toBe(ids[1] ?? -1);
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorRow(frame)).toContain(`#${ids[1]} Ticket 2`);
    // The first row of the list, under the view's line.
    expect(lines(frame)[rowOf(frame, "› #") - 1]).toBe(viewLine(frame));
  });
});

describe("open", () => {
  test("enter opens the ticket under the cursor: it becomes the selection and the notice says so", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { enter } = await mountTickets(mount, loaded);
    const frame = await enter();
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(frame).toContain(`ticket ${ids[1]} is selected; the ticket detail is not available yet`);
    expect(app.getState().screens).toHaveLength(1);
  });

  test("a view with no tickets has nothing to open: the command is left out of the palette", async () => {
    const loaded = await ticketsProject(spread(2, ["Todo"]));
    const { app } = loaded;
    const { enter, press, setup } = await mountTickets(mount, loaded, { view: "backlog" });
    const frame = await enter();
    expect(frame).toContain("No tickets");
    expect(app.getState().notice).toBeNull();
    expect(selectedId(app)).toBeNull();
    await press("?");
    const help = setup.captureCharFrame();
    expect(help).toContain("Backlog view");
    expect(help).not.toContain("Open ticket");
  });
});
