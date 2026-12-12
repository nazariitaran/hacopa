import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, screenKinds } from "../state/helpers.ts";
import { mountTickets, spread, ticketsProject } from "../tickets/helpers.tsx";
import { columnOf, lineWith, rowOf, strayColours } from "../widgets/helpers.tsx";
import {
  helpBoxRows,
  listedKeys,
  mountPages,
  mountStatusList,
  mountThemeSelect,
  pageRan,
  TREE_PAGES,
} from "./command-lists.tsx";

const mount = mountPerTest();

afterEach(closeHandles);

beforeEach(() => {
  pageRan.length = 0;
});

function openHelp(setup: Mounted): Promise<string> {
  return step(setup, () => setup.mockInput.pressKey("?"));
}

describe("help", () => {
  test("lists every command of the active layers with its current binding, a rebound one included, grouped under headings, one with no key left out", async () => {
    const harness = await mountPages(mount, {
      keyBindings: { "app.refresh": ["ctrl+g"], "test.go": ["h"] },
    });
    const { setup, app, registry } = harness;
    await step(setup, () => app.actions.pushScreen("docs"));
    const frame = await openHelp(setup);
    expect(screenKinds(harness)).toEqual(["tickets", "docs", "help"]);
    const rows = helpBoxRows(frame);
    expect(rows.filter((row) => !row.includes("  "))).toEqual(["Other", "General"]);
    // Back is listed with the general keys, and Idle has no key.
    expect(rows.slice(1, 4)).toEqual(["h  Go elsewhere", "General", "esc  Back"]);
    expect(rows).toContain("ctrl+g  Refresh");
    expect(rows).toContain("q, ctrl+c  Quit");
    const active = new Set(["page:other", "stack", "global"]);
    for (const spec of registry.commands) {
      if (spec.layer === "page:selection") continue;
      const listed = rows.some((row) => row === spec.title || row.endsWith(`  ${spec.title}`));
      const expected = active.has(spec.layer) && registry.keysOf(spec.id).length > 0;
      expect(`${spec.id} ${listed}`).toBe(`${spec.id} ${expected}`);
    }
  });

  test("? opens it and closes it again, and escape closes it", async () => {
    const harness = await mountPages(mount);
    const { setup, clock } = harness;
    await openHelp(setup);
    expect(pageRan).toEqual([]);
    await openHelp(setup);
    expect(screenKinds(harness)).toEqual(["tickets"]);
    await openHelp(setup);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(screenKinds(harness)).toEqual(["tickets"]);
  });

  test("its list scrolls with the arrow keys when it is taller than the screen", async () => {
    const harness = await mountPages(mount);
    const { setup } = harness;
    await step(setup, () => setup.renderer.resize(70, 9));
    await openHelp(setup);
    // The rows end in the scroll bar's column.
    const first = (helpBoxRows(setup.captureCharFrame())[0] ?? "")
      .replace("", "")
      .replace(/ *[█▄▀]$/, "");
    const onDocs = (shown: string) =>
      helpBoxRows(shown).some((row) => row.startsWith("") && row.includes("Docs"));
    let frame = setup.captureCharFrame();
    for (let tries = 0; tries < 40 && !onDocs(frame); tries++) {
      frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    }
    expect(onDocs(frame)).toBe(true);
    expect(first).not.toBe("");
    expect(helpBoxRows(frame).some((row) => row.includes(first))).toBe(false);
  });

  test("lists Copy while there is a selection on the screen", async () => {
    const harness = await mountPages(mount);
    const { setup, app } = harness;
    const page = await step(setup, () => app.actions.showPage("docs"));
    const y = rowOf(page, "other page");
    const x = columnOf(lineWith(page, "other page"), "other page");
    await step(setup, () => setup.mockMouse.drag(x, y, x + 4, y));
    await step(setup);
    const rows = helpBoxRows(await openHelp(setup));
    expect(rows.slice(0, 2)).toEqual(["Selection", "ctrl+c  Copy"]);
    expect(rows).toContain("q  Quit");
  });

  test("with the status list focused, lists the table's row keys, then the list's commands under Statuses, then the page's", async () => {
    const harness = await mountStatusList(mount);
    const { setup } = harness;
    expect(screenKinds(harness)).toEqual(["tickets", "settings"]);
    const rows = helpBoxRows(await openHelp(setup));
    expect(screenKinds(harness)).toEqual(["tickets", "settings", "help"]);
    // The page's escape, back to the sidebar, takes the stack's Back.
    const headings = ["Rows", "Statuses", "Settings", "General"];
    expect(rows.filter((row) => headings.includes(row))).toEqual([
      "Rows",
      "Statuses",
      "Settings",
      "General",
    ]);
    expect(rows.slice(1, 7)).toEqual([
      "↑  Up",
      "↓  Down",
      "pgup  Page up",
      "pgdn  Page down",
      "home  First",
      "end  Last",
    ]);
    const statuses = rows.indexOf("Statuses");
    expect(rows.slice(statuses + 1, statuses + 7)).toEqual([
      "a  Add status",
      "r  Rename status",
      "⇧↑  Move status up",
      "⇧↓  Move status down",
      "del, ⌫  Remove status",
      "s  Start new tickets here",
    ]);
  });

  test("with the Theme select focused, lists the form's keys and leaves out the commands whose keys the form took", async () => {
    const harness = await mountThemeSelect(mount);
    const rows = helpBoxRows(await openHelp(harness.setup));
    expect(screenKinds(harness)).toEqual(["tickets", "settings", "help"]);
    // The Theme is the form's first field, so `up` has no field to go to.
    expect(rows.slice(0, 10)).toEqual([
      "Select",
      "enter, space  Open the list",
      "←  Previous option",
      "→  Next option",
      "Form",
      "tab  Next field",
      "⇧tab  Previous field",
      "↓  Next field",
      "ctrl+s  Save",
      "esc  Cancel",
    ]);
    for (const title of ["Next part", "Previous part", "Back"]) {
      expect(rows.some((row) => row.endsWith(title))).toBe(false);
    }
  });

  test("with a tree focused, lists its open and close under Tree", async () => {
    const harness = await mountPages(mount, undefined, TREE_PAGES);
    const rows = helpBoxRows(await openHelp(harness.setup));
    const tree = rows.indexOf("Tree");
    expect(tree).toBeGreaterThan(0);
    expect(rows.slice(tree + 1, tree + 3)).toEqual(["→  Open", "←  Close"]);
  });

  test("with the backlog focused, lists its moves under Backlog", async () => {
    const loaded = await ticketsProject(spread(3, ["Backlog"]));
    const page = await mountTickets(mount, loaded, { view: "backlog", height: 50 });
    const rows = helpBoxRows(await openHelp(page.setup));
    const backlog = rows.indexOf("Backlog");
    expect(backlog).toBeGreaterThan(0);
    expect(rows.slice(backlog + 1, backlog + 5)).toEqual([
      "⇧↑  Move ticket up",
      "⇧↓  Move ticket down",
      "⇧home  Move ticket to the top",
      "⇧end  Move ticket to the bottom",
    ]);
  });

  test("with the ticket table focused, lists its filter and sort commands, reverse once it is sorted", async () => {
    const loaded = await ticketsProject(spread(3, ["To do"]));
    const page = await mountTickets(mount, loaded, { view: "table", height: 50 });
    const unsorted = helpBoxRows(await openHelp(page.setup));
    const tickets = unsorted.indexOf("Tickets");
    expect(tickets).toBeGreaterThan(0);
    expect(unsorted.slice(tickets + 1, tickets + 3)).toEqual([
      "/  Filter tickets",
      "o  Sort by next column",
    ]);
    expect(unsorted.some((row) => /Ticket (view|table)|Reverse sort|Clear filter/.test(row))).toBe(
      false,
    );
    await openHelp(page.setup);
    await page.press("o");
    const sorted = helpBoxRows(await openHelp(page.setup));
    expect(sorted.slice(tickets + 1, tickets + 4)).toEqual([
      "/  Filter tickets",
      "o  Sort by next column",
      "⇧o  Reverse sort",
    ]);
    await openHelp(page.setup);
    await page.press("k", { ctrl: true });
    expect(screenKinds(page)).toEqual(["tickets", "palette"]);
    expect(listedKeys(page.app)).toMatchObject({
      "ticket-table.filter": ["/"],
      "ticket-table.next-sort": ["o"],
      "ticket-table.reverse-sort": ["⇧o"],
    });
  });

  test("it and the palette draw only the theme's colours", async () => {
    const { setup, clock } = await mountPages(mount);
    await openHelp(setup);
    expect(strayColours(setup.captureSpans(), HACOPA)).toEqual([]);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
    await step(setup, () => setup.mockInput.typeText("e"));
    expect(strayColours(setup.captureSpans(), HACOPA)).toEqual([]);
  });
});
