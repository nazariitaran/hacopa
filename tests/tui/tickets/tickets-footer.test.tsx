import { afterEach, describe, expect, test } from "bun:test";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { footerOf } from "../commands/harness.tsx";
import { mountPerTest } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { BOARD_STATUSES, mountTickets, spread, ticketsProject } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const FOOTERS: Record<TicketView, Record<80 | 120, string>> = {
  board: {
    80: "↑↓←→ Move  n New  e Edit  s Status  del Delete  enter Open  ? Help  q Quit",
    120: "↑↓←→ Move  n New  e Edit  s Status  del Delete  enter Open  [] View  ? Help  ctrl+k Commands  q Quit  ctrl+r Refresh",
  },
  backlog: {
    80: "↑↓ Move  ⇧↑↓ Reorder  n New  e Edit  s Status  del Delete  enter Open  ? Help",
    120: "↑↓ Move  ⇧↑↓ Reorder  n New  e Edit  s Status  del Delete  enter Open  ? Help  ctrl+k Commands  q Quit  , Settings",
  },
  table: {
    80: "↑↓ Move  / Filter  o Sort  n New  e Edit  s Status  del Delete  ? Help",
    120: "↑↓ Move  / Filter  o Sort  n New  e Edit  s Status  del Delete  enter Open  [] View  ? Help  ctrl+k Commands  q Quit",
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
      test(`on the ${view} at ${width} columns: the moves as one hint, the actions, then the view and global keys`, async () => {
        const footer = await footerAt(view, width);
        expect(footer).toBe(FOOTERS[view][width]);
        for (const hidden of ["pgup", "pgdn", "home", "end", "Page", "First", "Last"]) {
          expect(footer).not.toContain(hidden);
        }
      });
    }
  }

  test("shows a command only while it can act: no edit, status or delete on an empty board", async () => {
    const loaded = await ticketsProject([]);
    const { setup } = await mountTickets(mount, loaded, { width: 80 });
    expect(footerOf(setup.captureCharFrame())).toBe(
      "↑↓←→ Move  n New  ? Help  ctrl+k Commands  q Quit  ctrl+r Refresh  , Settings",
    );
  });

  test("shows the table's reverse once it is sorted, and its clear once it is filtered", async () => {
    const loaded = await ticketsProject(spread(3, ["Todo"]));
    const { setup, press, pressEscape } = await mountTickets(mount, loaded, {
      view: "table",
      width: 120,
    });
    expect(footerOf(setup.captureCharFrame())).not.toContain("Reverse");
    expect(footerOf(await press("o"))).toStartWith("↑↓ Move  / Filter  o Sort  ⇧o Reverse  n New");
    await press("/");
    await press("x");
    expect(footerOf(setup.captureCharFrame())).toStartWith(
      "↑↓ Move  ctrl+c Copy  ctrl+x Cut  ctrl+v Paste  esc Leave filter",
    );
    expect(footerOf(await pressEscape())).toStartWith(
      "↑↓ Move  / Filter  esc Clear filter  o Sort  ⇧o Reverse  n New",
    );
  });
});
