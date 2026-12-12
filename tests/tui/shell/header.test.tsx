import { afterEach, describe, expect, test } from "bun:test";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { mountTickets, ticketsProject } from "../tickets/helpers.tsx";
import { cellColours, columnOf, lines } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const PAGES = ["Docs", "Tickets", "Milestones", "Plans", "Inbox"];

async function opened(width: number) {
  const loaded = await ticketsProject([{ title: "Draw the board", status: "To do" }]);
  return mountTickets(mount, loaded, { width, height: 24 });
}

/** The columns of `text` on row 1, the rule, drawn in `colour`. */
function ruleUnder(
  setup: { captureSpans: () => Parameters<typeof cellColours>[0] },
  colour: string,
) {
  return cellColours(setup.captureSpans(), 1)
    .map((cell, column) => ({ ...cell, column }))
    .filter((cell) => cell.fg === colour && cell.char !== " ")
    .map((cell) => cell.column);
}

describe("the header", () => {
  test("names the project once and lists the pages in order, with no frame around the app", async () => {
    const { setup } = await opened(120);
    const [header, rule] = lines(setup.captureCharFrame());
    expect(header).toStartWith(" demo  │  Docs   Tickets   Milestones   Plans   Inbox");
    expect(header?.indexOf("demo")).toBe(header?.lastIndexOf("demo"));
    expect(rule).toMatch(/^[─━]+$/);
    expect(setup.captureCharFrame()).not.toContain("┌─hacopa");
    const columns = PAGES.map((page) => columnOf(header ?? "", page));
    expect(columns).toEqual([...columns].sort((a, b) => a - b));
  });

  test("the rule is heavy in the accent colour under the page on show, and moves with it", async () => {
    const { setup, press } = await opened(120);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    const tickets = columnOf(header, "Tickets");
    const heavy = ruleUnder(setup, HACOPA.colours.accent);
    expect(heavy[0]).toBe(tickets - 1);
    expect(heavy.at(-1)).toBe(tickets + "Tickets".length);
    await press("D", { shift: true });
    const docs = columnOf(lines(setup.captureCharFrame())[0] ?? "", "Docs");
    expect(ruleUnder(setup, HACOPA.colours.accent)[0]).toBe(docs - 1);
  });

  test("the page's views sit at the right, the one on show underlined in the focus colour", async () => {
    const { setup, press } = await opened(120);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    expect(header).toEndWith("Board   Table   Backlog");
    const board = columnOf(header, "Board");
    expect(ruleUnder(setup, HACOPA.colours.focus)).toEqual([
      board,
      board + 1,
      board + 2,
      board + 3,
      board + 4,
    ]);
    await press("]");
    const table = columnOf(lines(setup.captureCharFrame())[0] ?? "", "Table");
    expect(ruleUnder(setup, HACOPA.colours.focus)[0]).toBe(table);
  });

  test("a click on a view shows it", async () => {
    const { setup, app } = await opened(120);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    await step(setup, () => setup.mockMouse.click(columnOf(header, "Backlog"), 0));
    expect(app.getState().ticketsPage.view).toBe("backlog");
  });

  test("in a terminal too narrow for the wide gaps they close up, so the name and every view fit", async () => {
    const { setup } = await opened(76);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    expect(header).toStartWith(" demo │ Docs  Tickets  Milestones  Plans  Inbox");
    expect(header).toEndWith("Board  Table  Backlog");
  });

  test("where even the close gaps leave no room for the views, they go and the name stays whole", async () => {
    const { setup } = await opened(60);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    expect(header).toStartWith(" demo  │  Docs   Tickets   Milestones   Plans   Inbox");
    expect(header).not.toContain("Board");
  });

  test("the tabs stay put as pages with and without views take turns", async () => {
    const { setup, press } = await opened(76);
    const before = lines(setup.captureCharFrame())[0] ?? "";
    await press("M", { shift: true });
    const after = lines(setup.captureCharFrame())[0] ?? "";
    for (const page of PAGES) expect(columnOf(after, page)).toBe(columnOf(before, page));
  });

  test("a screen pushed over the page keeps its tab marked and shows no views; a ticket's detail shows no name either", async () => {
    const { setup, enter, press } = await opened(120);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    const tickets = columnOf(header, "Tickets");
    await enter();
    const detail = lines(setup.captureCharFrame())[0] ?? "";
    expect(detail).toEndWith("Inbox");
    expect(ruleUnder(setup, HACOPA.colours.accent)[0]).toBe(tickets - 1);
    await press("e");
    const form = lines(setup.captureCharFrame())[0] ?? "";
    expect(form).toEndWith("‹ Edit #1");
    expect(form).not.toContain("Backlog");
    expect(ruleUnder(setup, HACOPA.colours.accent)[0]).toBe(tickets - 1);
  });

  test("the settings light no tab, and the tab under them lights again once they close", async () => {
    const { setup, press, pressEscape } = await opened(120);
    const tickets = columnOf(lines(setup.captureCharFrame())[0] ?? "", "Tickets");
    await press(",");
    const [header, rule] = lines(setup.captureCharFrame());
    expect(header).toEndWith("‹ Settings");
    expect(rule).not.toContain("━");
    expect(ruleUnder(setup, HACOPA.colours.accent)).toEqual([]);
    await pressEscape();
    expect(ruleUnder(setup, HACOPA.colours.accent)[0]).toBe(tickets - 1);
  });

  test("help over the settings lights no tab either", async () => {
    const { setup, press } = await opened(120);
    await press(",");
    await press("?");
    expect(lines(setup.captureCharFrame())[1]).not.toContain("━");
  });
});
