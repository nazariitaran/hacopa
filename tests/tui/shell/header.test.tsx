import { afterEach, describe, expect, test } from "bun:test";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, screenKinds } from "../state/helpers.ts";
import { mountTickets, ticketsProject, until } from "../tickets/helpers.tsx";
import { cellColours, columnOf, focusedButton, lines } from "../widgets/helpers.tsx";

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

  test("a screen pushed over the page keeps its tab marked, and names the screen it goes back to in place of the views", async () => {
    const { setup, enter, press } = await opened(120);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    const tickets = columnOf(header, "Tickets");
    await enter();
    const detail = lines(setup.captureCharFrame())[0] ?? "";
    expect(detail).toEndWith("  ‹ Tickets");
    expect(ruleUnder(setup, HACOPA.colours.accent)[0]).toBe(tickets - 1);
    await press("e");
    const form = lines(setup.captureCharFrame())[0] ?? "";
    expect(form).toEndWith("  ‹ #1 Draw the board");
    expect(form).not.toContain("Backlog");
    expect(ruleUnder(setup, HACOPA.colours.accent)[0]).toBe(tickets - 1);
  });

  test("the settings light no tab, and the tab under them lights again once they close", async () => {
    const { setup, press, pressEscape } = await opened(120);
    const tickets = columnOf(lines(setup.captureCharFrame())[0] ?? "", "Tickets");
    await press(",");
    const [header, rule] = lines(setup.captureCharFrame());
    expect(header).toEndWith("  ‹ Tickets");
    expect(setup.captureCharFrame()).toContain("Settings");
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

  describe("the way back", () => {
    const headerOf = (setup: { captureCharFrame: () => string }) =>
      lines(setup.captureCharFrame())[0] ?? "";
    const clickBack = (setup: Awaited<ReturnType<typeof opened>>["setup"]) =>
      step(setup, () => setup.mockMouse.click(columnOf(headerOf(setup), "‹") + 2, 0));

    test("from a ticket opened on another names that ticket, and an overlay changes nothing", async () => {
      const loaded = await ticketsProject([{ title: "Draw the board" }, { title: "Ship it" }]);
      const { setup, app, press, pressEscape } = await mountTickets(mount, loaded, {
        width: 120,
        height: 24,
      });
      await step(setup, () => app.actions.pushTicket(1));
      await step(setup, () => app.actions.pushTicket(2));
      expect(headerOf(setup)).toEndWith("  ‹ #1 Draw the board");
      await press("?");
      expect(screenKinds(loaded).at(-1)).toBe("help");
      expect(headerOf(setup)).toEndWith("  ‹ #1 Draw the board");
      await pressEscape();
      await pressEscape();
      expect(headerOf(setup)).toEndWith("  ‹ Tickets");
    });

    test("passes over an overlay the screen was opened from", async () => {
      const loaded = await ticketsProject([{ title: "Draw the board" }], [], ["Alpha"]);
      const { setup, app } = await mountTickets(mount, loaded, { width: 120, height: 24 });
      const milestoneId = app.getState().project?.milestones[0]?.id ?? -1;
      await step(setup, () => app.actions.pushMilestone(milestoneId));
      await step(setup, () => app.actions.pushDescription({ milestoneId }));
      await step(setup, () => app.actions.pushTicket(1));
      expect(headerOf(setup)).toEndWith("  ‹ Alpha");
      await clickBack(setup);
      expect(screenKinds(loaded)).toEqual(["tickets", "milestone"]);
    });

    test("a long name is cut to the room beside the tabs, the number kept", async () => {
      const loaded = await ticketsProject([{ title: "A title ".repeat(12) }, { title: "Second" }]);
      const { setup, app } = await mountTickets(mount, loaded, { width: 80, height: 24 });
      await step(setup, () => app.actions.pushTicket(1));
      await step(setup, () => app.actions.pushTicket(2));
      expect(headerOf(setup)).toMatch(/Inbox {2,}‹ #1 A title.*…$/);
    });

    test("a click goes back one screen, and keys work there", async () => {
      const { setup, app, enter, press } = await opened(120);
      await enter();
      await press("e");
      await until(setup, () => setup.renderer.currentFocusedEditor !== null);
      await clickBack(setup);
      expect(app.getState().screens.map((each) => each.kind)).toEqual(["tickets", "ticket"]);
      await clickBack(setup);
      expect(app.getState().screens.map((each) => each.kind)).toEqual(["tickets"]);
      await press("]");
      expect(app.getState().ticketsPage.view).toBe("table");
    });

    test("a click asks before a changed form closes, and not for a draft on the screen it goes to", async () => {
      const { setup, app, enter, press } = await opened(120);
      const kinds = () => app.getState().screens.map((each) => each.kind);
      await enter();
      await press("e");
      await until(setup, () => setup.renderer.currentFocusedEditor !== null);
      await step(setup, () => setup.mockInput.typeText("X"));
      const asked = await clickBack(setup);
      expect(asked).toContain("Leave the changes?");
      await enter();
      expect(kinds()).toEqual(["tickets", "ticket", "ticket-form"]);
      await step(setup, () => app.actions.pushTicket(1));
      expect(headerOf(setup)).toEndWith("  ‹ Edit #1");
      await clickBack(setup);
      expect(kinds()).toEqual(["tickets", "ticket", "ticket-form"]);
      await clickBack(setup);
      await step(setup, () => setup.mockInput.pressTab({ shift: true }));
      expect(focusedButton(setup)).toBe("[ Leave ]");
      await enter();
      expect(kinds()).toEqual(["tickets", "ticket"]);
    });
  });
});
