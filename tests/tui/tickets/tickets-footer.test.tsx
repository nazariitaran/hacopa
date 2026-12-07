import { afterEach, describe, expect, test } from "bun:test";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { footerOf } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { focusConfirm } from "../widgets/helpers.tsx";
import {
  BOARD_STATUSES,
  mountTickets,
  runElsewhere,
  spread,
  ticketsProject,
  until,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** The page's own hints, which the global ones follow. */
const FOOTERS: Record<TicketView, Record<80 | 120, string>> = {
  board: {
    80: "↑↓←→ Move  enter Open  n New  e Edit  s Status  / Filter",
    120: "↑↓←→ Move  enter Open  n New  e Edit  s Status  / Filter  del Delete  [] View",
  },
  backlog: {
    80: "↑↓ Move  enter Open  n New  e Edit  s Status  ⇧↑↓ Reorder",
    120: "↑↓ Move  enter Open  n New  e Edit  s Status  ⇧↑↓ Reorder  / Filter  o Sort  del Delete  [] View",
  },
  table: {
    80: "↑↓ Move  enter Open  n New  e Edit  s Status  / Filter  o Sort",
    120: "↑↓ Move  enter Open  n New  e Edit  s Status  / Filter  o Sort  del Delete  [] View",
  },
};

async function footerAt(view: TicketView, width: number): Promise<string> {
  const loaded = await ticketsProject(spread(5, ["Backlog", ...BOARD_STATUSES]));
  const { setup } = await mountTickets(mount, loaded, { view, width });
  return footerOf(setup.captureCharFrame());
}

describe("the Tickets page's footer", () => {
  for (const view of ["board", "backlog", "table"] as const) {
    for (const width of [80, 120] as const) {
      test(`on the ${view} at ${width} columns: the moves as one hint, the actions, then the view keys`, async () => {
        const footer = await footerAt(view, width);
        expect(footer).toStartWith(`${FOOTERS[view][width]}  `);
        const dropped = FOOTERS[view][120]
          .split("  ")
          .filter((hint) => !FOOTERS[view][width].includes(hint));
        for (const hint of dropped) expect(footer).not.toContain(hint);
        for (const hidden of [
          "pgup",
          "pgdn",
          "home",
          "end",
          "Page",
          "First",
          "Last",
          "1 Board",
          "2 Table",
          "3 Backlog",
        ]) {
          expect(footer).not.toContain(hidden);
        }
      });
    }
  }

  test("orders the same hints the same way on the board, the backlog and the Milestones page", async () => {
    const loaded = await ticketsProject(spread(4, ["To do", "Backlog"]), [], ["Alpha", "Beta"]);
    const { setup } = await mountTickets(mount, loaded, { width: 120 });
    const footers = [footerOf(setup.captureCharFrame())];
    footers.push(footerOf(await step(setup, () => loaded.app.actions.showTicketsView("backlog"))));
    footers.push(footerOf(await step(setup, () => loaded.app.actions.showPage("milestones"))));
    for (const footer of footers) {
      expect(footer.indexOf("enter Open")).toBeGreaterThanOrEqual(0);
      expect(footer.indexOf("enter Open")).toBeLessThan(footer.indexOf("n New"));
      expect(footer.indexOf("n New")).toBeLessThan(footer.indexOf("e Edit"));
    }
  });

  test("shows no Quit hint over a form or a dialog", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { setup, press, pressEscape } = await mountTickets(mount, loaded, { width: 120 });
    expect(footerOf(setup.captureCharFrame())).toContain("q Quit");
    await press("n");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    expect(footerOf(setup.captureCharFrame())).not.toContain("Quit");
    expect(footerOf(await pressEscape())).toContain("q Quit");
    await press("DELETE");
    expect(loaded.app.getState().screens.at(-1)?.kind).toBe("dialog");
    expect(footerOf(setup.captureCharFrame())).not.toContain("Quit");
  });

  test("shows a command only while it can act: no edit, status or delete on an empty board", async () => {
    const loaded = await ticketsProject([]);
    const { setup } = await mountTickets(mount, loaded, { width: 80 });
    const footer = footerOf(setup.captureCharFrame());
    expect(footer).toStartWith("↑↓←→ Move  n New  / Filter  [] View  ");
    for (const hint of ["Open", "Edit", "Status", "Delete"]) expect(footer).not.toContain(hint);
  });

  test("shows the table's reverse once it is sorted, and its clear once it is filtered", async () => {
    const loaded = await ticketsProject(spread(3, ["To do"]));
    const { setup, press, pressEscape } = await mountTickets(mount, loaded, {
      view: "table",
      width: 120,
    });
    expect(footerOf(setup.captureCharFrame())).not.toContain("Reverse");
    expect(footerOf(await press("o"))).toStartWith(
      "↑↓ Move  enter Open  n New  e Edit  s Status  / Filter  o Sort  ⇧o Reverse  del Delete",
    );
    await press("/");
    await press("x");
    // The filter shows no row, so the table has nothing to move over.
    expect(footerOf(setup.captureCharFrame())).toStartWith(
      "esc Leave filter  ctrl+c Copy  ctrl+x Cut  ctrl+v Paste",
    );
    await press("BACKSPACE");
    expect(footerOf(setup.captureCharFrame())).toStartWith(
      "↑↓ Move  esc Leave filter  ctrl+c Copy  ctrl+x Cut  ctrl+v Paste",
    );
    await press("x");
    expect(footerOf(await pressEscape())).toStartWith(
      "n New  / Filter  o Sort  ⇧o Reverse  esc Clear filter",
    );
  });

  test("offers no reorder on an empty backlog", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { view: "backlog", width: 120 });
    const footer = footerOf(setup.captureCharFrame());
    expect(footer).toStartWith("n New  / Filter  o Sort  [] View");
    expect(footer).not.toContain("Reorder");
    expect(footer).not.toContain("Move");
  });

  test("follows the board's cursor onto an empty column and back", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { setup, arrow } = await mountTickets(mount, loaded, { width: 120 });
    expect(footerOf(setup.captureCharFrame())).toContain("e Edit  s Status  / Filter  del Delete");
    const parked = footerOf(await arrow("right"));
    expect(parked).toStartWith("↑↓←→ Move  n New  / Filter  [] View");
    expect(parked).not.toContain("Edit");
    expect(footerOf(await arrow("left"))).toContain("e Edit  s Status  / Filter  del Delete");
  });

  test("drops the ticket actions once the board's last ticket is deleted", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const { setup, press, enter } = await mountTickets(mount, loaded, { width: 120 });
    await press("DELETE");
    await focusConfirm(setup);
    await enter();
    const frame = await until(setup, () => loaded.app.getState().project?.tickets.length === 0);
    expect(footerOf(frame)).toStartWith("↑↓←→ Move  n New  / Filter  [] View");
    expect(footerOf(frame)).not.toContain("Edit");
  });

  test("brings the ticket actions back when the table's filter that showed no row is cleared", async () => {
    const loaded = await ticketsProject(spread(3, ["To do"]));
    const { press, pressEscape } = await mountTickets(mount, loaded, {
      view: "table",
      width: 120,
    });
    await press("/");
    for (const letter of "zzz") await press(letter);
    const empty = footerOf(await pressEscape());
    expect(empty).toStartWith("n New  / Filter  o Sort  esc Clear filter  [] View  ");
    expect(footerOf(await pressEscape())).toStartWith(
      "↑↓ Move  enter Open  n New  e Edit  s Status  / Filter  o Sort  del Delete",
    );
  });

  test("passes the key of a command that cannot act to the one below: esc Back on an unfiltered table", async () => {
    const loaded = await ticketsProject(spread(3, ["To do"]));
    const { setup } = await mountTickets(mount, loaded, { view: "table", width: 140 });
    const frame = await step(setup, () => loaded.app.actions.pushScreen("tickets"));
    expect(footerOf(frame)).toContain("esc Back");
    expect(footerOf(frame)).not.toContain("Clear filter");
  });

  test("follows the detail's dependency cursor between a ticket the state holds and one it does not", async () => {
    const loaded = await ticketsProject([{ title: "Base" }, { title: "Top", dependsOn: [1] }]);
    const { setup, arrow, enter } = await mountTickets(mount, loaded, {
      view: "table",
      width: 140,
    });
    await step(setup, () => loaded.app.actions.selectTicket(2));
    await enter();
    await runElsewhere(loaded, ["ticket", "create", "--title", "Elsewhere"]);
    await runElsewhere(loaded, ["ticket", "update", "2", "--add-dep", "3"]);
    await step(setup, async () => {
      await loaded.app.actions.updateTicket(2, { assignee: "cy" });
    });
    await step(setup, () => setup.mockInput.pressTab());
    expect(footerOf(setup.captureCharFrame())).toContain("enter Open dependency");
    expect(footerOf(await arrow("down"))).not.toContain("Open dependency");
    expect(footerOf(await arrow("up"))).toContain("enter Open dependency");
  });
});
