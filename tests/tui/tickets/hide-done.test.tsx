import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import { openTicket } from "../../../src/tui/tickets/commands.ts";
import { cursorLine } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, topKind } from "../state/helpers.ts";
import { lineWith } from "../widgets/helpers.tsx";
import {
  agedTicketsProject,
  BOARD_STATUSES,
  boardCursor,
  cliRankOrder,
  columnsOf,
  mountTickets,
  selectedId,
  WONT_DO,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Rank order: an old Done, a recent Done, an old To do and an old Backlog ticket. */
const AGED = [
  { title: "Old done", status: "Done", daysAgo: 40 },
  { title: "Recent done", status: "Done", daysAgo: 10 },
  { title: "Old to do", daysAgo: 40 },
  { title: "Old backlog", status: "Backlog", daysAgo: 40 },
];

describe("Done tickets unchanged for longer than the project's setting", () => {
  test("the board leaves them out, and the CLI still lists them", async () => {
    const loaded = await agedTicketsProject(AGED);
    const { setup } = await mountTickets(mount, loaded);
    const frame = setup.captureCharFrame();
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([[3], [], [2]]);
    expect(frame).not.toContain("Old done");
    expect(await cliRankOrder(loaded)).toEqual([1, 2, 3, 4]);
  });

  test("the table leaves them out of its rows and its count", async () => {
    const loaded = await agedTicketsProject(AGED);
    const { setup } = await mountTickets(mount, loaded, { view: "table" });
    const frame = setup.captureCharFrame();
    for (const title of ["Recent done", "Old to do", "Old backlog"]) expect(frame).toContain(title);
    expect(frame).not.toContain("Old done");
    expect(lineWith(frame, "Filter")).toContain("3 tickets");
  });

  test("a complete status of another name hides its tickets too", async () => {
    const loaded = await agedTicketsProject(
      [{ title: "Dropped long ago", status: WONT_DO.name, daysAgo: 40 }, { title: "Still to do" }],
      30,
      [WONT_DO],
    );
    const { setup } = await mountTickets(mount, loaded, { view: "table" });
    const frame = setup.captureCharFrame();
    expect(frame).toContain("Still to do");
    expect(frame).not.toContain("Dropped long ago");
  });

  test("clearing the setting shows them again at once; setting it hides them again", async () => {
    const loaded = await agedTicketsProject(AGED);
    const { setup } = await mountTickets(mount, loaded);
    const { actions } = loaded.app;
    await act(() => actions.setProjectSetting({ key: "hideDoneAfterDays", value: undefined }));
    let frame = await step(setup);
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([[3], [], [1, 2]]);
    await act(() => actions.setProjectSetting({ key: "hideDoneAfterDays", value: 5 }));
    frame = await step(setup);
    expect(columnsOf(frame, BOARD_STATUSES)).toEqual([[3], [], []]);
  });

  test("on the board, a selected ticket that becomes hidden hands the selection to the next card, which a click opens", async () => {
    const loaded = await agedTicketsProject(
      [
        { title: "To do one" },
        { title: "Old done", status: "Done", daysAgo: 40 },
        { title: "Recent done", status: "Done", daysAgo: 10 },
      ],
      9999,
    );
    const { setup, click } = await mountTickets(mount, loaded);
    await step(setup, () => loaded.app.actions.selectTicket(2));
    await act(() => loaded.app.actions.setProjectSetting({ key: "hideDoneAfterDays", value: 30 }));
    await step(setup);
    expect(selectedId(loaded.app)).toBe(3);
    expect(boardCursor(setup)).toBe(3);
    await click("Recent done");
    expect(topKind(loaded)).toBe("ticket");
    await act(() =>
      loaded.app.actions.setProjectSetting({ key: "hideDoneAfterDays", value: undefined }),
    );
    expect(selectedId(loaded.app)).toBe(3);
  });

  test("in the table, a selected ticket that becomes hidden hands the selection to the next row", async () => {
    const loaded = await agedTicketsProject(
      [
        { title: "First" },
        { title: "Second" },
        { title: "Old done", status: "Done", daysAgo: 40 },
        { title: "Fourth" },
      ],
      9999,
    );
    const { setup } = await mountTickets(mount, loaded, { view: "table" });
    await step(setup, () => loaded.app.actions.selectTicket(3));
    await act(() => loaded.app.actions.setProjectSetting({ key: "hideDoneAfterDays", value: 30 }));
    expect(selectedId(loaded.app)).toBe(4);
  });

  test("opening a hidden ticket from the palette leaves the selection on a shown one, where the filter's keys start", async () => {
    const loaded = await agedTicketsProject([
      { title: "First" },
      { title: "Old done", status: "Done", daysAgo: 40 },
      { title: "Third" },
      { title: "Fourth" },
    ]);
    const { setup, press, arrow, pressEscape } = await mountTickets(mount, loaded, {
      view: "table",
    });
    await step(setup, () => openTicket(loaded.app, 2));
    expect(topKind(loaded)).toBe("ticket");
    expect(selectedId(loaded.app)).toBe(3);
    const back = await pressEscape();
    expect(topKind(loaded)).toBe("tickets");
    expect(cursorLine(back)).toContain("Third");
    await press("/");
    await arrow("down");
    expect(selectedId(loaded.app)).toBe(4);
  });

  test("a selected ticket that becomes hidden hands the cursor on to one the view shows", async () => {
    const loaded = await agedTicketsProject(AGED, 9999);
    const { setup } = await mountTickets(mount, loaded, { view: "table" });
    await step(setup, () => loaded.app.actions.selectTicket(1));
    await act(() => loaded.app.actions.setProjectSetting({ key: "hideDoneAfterDays", value: 30 }));
    await step(setup);
    expect(selectedId(loaded.app)).toBe(2);
  });
});
