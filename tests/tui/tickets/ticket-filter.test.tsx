import { afterEach, describe, expect, test } from "bun:test";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { lineWith } from "../widgets/helpers.tsx";
import { boardCursor, mountTickets, selectedId, ticketsProject, until } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

async function project() {
  return ticketsProject([
    { title: "Parse flags", status: "To do", tags: ["cli"] },
    { title: "Draw the board", status: "To do", tags: ["tui"] },
    { title: "Write help", status: "In progress", tags: ["cli"] },
    { title: "Theme colours", status: "Done", tags: ["tui"] },
    { title: "Old idea", status: "Backlog", tags: ["cli"] },
    { title: "Someday", status: "Backlog", tags: ["tui"] },
  ]);
}

async function filtered(view: "board" | "backlog", text: string) {
  const loaded = await project();
  const mounted = await mountTickets(mount, loaded, { view, width: 100, height: 24 });
  const { setup, press } = mounted;
  await press("/");
  await step(setup, () => setup.mockInput.typeText(text));
  return { ...mounted, loaded, frame: setup.captureCharFrame() };
}

describe("the filter on the board", () => {
  test("hides the cards it does not match, and the count is of the board's tickets", async () => {
    const { frame } = await filtered("board", "cli");
    expect(frame).toContain("Parse flags");
    expect(frame).toContain("Write help");
    expect(frame).not.toContain("Draw the board");
    expect(frame).not.toContain("Theme colours");
    expect(lineWith(frame, "Filter")).toContain("2 of 4 tickets");
  });

  test("escape leaves the field, a second escape clears the filter and every card is back", async () => {
    const { frame: typed, pressEscape, setup, app } = await filtered("board", "cli");
    expect(typed).not.toContain("Theme colours");
    await pressEscape();
    await pressEscape();
    const frame = setup.captureCharFrame();
    expect(app.getState().ticketTable.filter).toBe("");
    expect(frame).toContain("Theme colours");
    expect(lineWith(frame, "Filter")).toContain("4 tickets");
  });

  test("a filter that hides the selected card moves the cursor to a card it shows", async () => {
    const { app, loaded, setup } = await filtered("board", "tui");
    expect(selectedId(app)).toBe(loaded.ids[1] ?? -1);
    expect(boardCursor(setup)).toBe(loaded.ids[1] ?? -1);
  });

  test("down from the field moves the cursor over the matching cards, in board order", async () => {
    const { app, loaded, arrow, setup } = await filtered("board", "cli");
    await arrow("down");
    expect(selectedId(app)).toBe(loaded.ids[2] ?? -1);
    expect(boardCursor(setup)).toBe(loaded.ids[2] ?? -1);
  });

  test("the filter lasts through a switch to the table, which shows the same matches", async () => {
    const { press, pressEscape, setup } = await filtered("board", "cli");
    await pressEscape();
    await press("2");
    const frame = setup.captureCharFrame();
    expect(frame).toContain("Old idea");
    expect(frame).not.toContain("Someday");
    expect(lineWith(frame, "Filter")).toContain("3 of 6 tickets");
  });
});

describe("the filter on the backlog", () => {
  test("hides the backlog tickets it does not match, and the count is of the backlog", async () => {
    const { frame } = await filtered("backlog", "tui");
    expect(frame).toContain("Someday");
    expect(frame).not.toContain("Old idea");
    expect(lineWith(frame, "Filter")).toContain("1 of 2 tickets");
  });

  test("a reorder steps past the tickets the filter hides", async () => {
    const loaded = await ticketsProject([
      { title: "First cli", status: "Backlog", tags: ["cli"] },
      { title: "Hidden", status: "Backlog", tags: ["tui"] },
      { title: "Second cli", status: "Backlog", tags: ["cli"] },
    ]);
    const { setup, press, arrow, pressEscape, app } = await mountTickets(mount, loaded, {
      view: "backlog",
      width: 100,
      height: 24,
    });
    await press("/");
    await step(setup, () => setup.mockInput.typeText("cli"));
    await arrow("down");
    expect(selectedId(app)).toBe(loaded.ids[2] ?? -1);
    await pressEscape();
    await step(setup, () => setup.mockInput.pressArrow("up", { shift: true }));
    await until(setup, () => app.getState().project?.tickets[0]?.title === "Second cli");
    expect(app.getState().project?.tickets.map((ticket) => ticket.title)).toEqual([
      "Second cli",
      "First cli",
      "Hidden",
    ]);
  });
});
