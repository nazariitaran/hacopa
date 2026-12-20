import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import type { MilestoneRecord } from "../../../src/core/entities/milestone.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import {
  deleteMilestone,
  renameMilestone,
  setMilestoneDate,
} from "../../../src/service/milestones.ts";
import { openProject } from "../../../src/service/projects.ts";
import { BAR_WIDTH } from "../../../src/tui/milestones/milestones-page.tsx";
import { footerOf } from "../commands/harness.tsx";
import { cursorLine, tabToField, unmark, until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, logLines, screenKinds } from "../state/helpers.ts";
import {
  cliJson,
  idArg,
  idOf,
  mountTickets,
  runElsewhere,
  ticketsProject,
} from "../tickets/helpers.tsx";
import {
  cellColours,
  columnOf,
  focusConfirm,
  focusedButton,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Tickets 1 and 2 in Alpha, one of them done; 3 in Beta; 4 in none; Gamma holds none. */
async function project(): Promise<LoadedApp & { ids: number[] }> {
  const loaded = await ticketsProject(
    [
      { title: "One", status: "To do", milestone: "Alpha" },
      { title: "Two", status: "Done", milestone: "Alpha" },
      { title: "Three", status: "In progress", milestone: "Beta" },
      { title: "Four", status: "To do" },
      { title: "Five", status: "Backlog", milestone: "Alpha" },
    ],
    [],
    ["Alpha", "Beta", "Gamma"],
  );
  await setMilestoneDate(
    loaded.handle,
    await idOf(loaded.handle, "milestone", "Alpha"),
    "2026-12-01",
  );
  await loaded.app.actions.refresh();
  return loaded;
}

/** The app over the Milestones page, with the keys a test of it uses. */
async function mountMilestones(loaded: LoadedApp, size = { width: 100, height: 30 }) {
  const mounted = await mountTickets(mount, loaded, size);
  const { setup } = mounted;
  const frame = await step(setup, () => loaded.app.actions.showPage("milestones"));
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const shift = (direction: "up" | "down") =>
    step(setup, () => setup.mockInput.pressArrow(direction, { shift: true }));
  const erase = async (count: number) => {
    for (let n = 0; n < count; n++) await mounted.press("BACKSPACE");
  };
  /** Moves focus to the form's field labelled `label`. */
  const field = (label: string) => tabToField(setup, label);
  const screens = () => screenKinds(loaded);
  const wait = (check: () => boolean) => until(setup, check);
  return {
    ...mounted,
    frame: await step(setup),
    first: frame,
    type,
    shift,
    erase,
    field,
    screens,
    wait,
  };
}

function milestones(loaded: LoadedApp): readonly MilestoneRecord[] {
  return loaded.app.getState().project?.milestones ?? [];
}

function names(loaded: LoadedApp): string[] {
  return milestones(loaded).map((milestone) => milestone.name);
}

function ticket(loaded: LoadedApp, id: number): TicketRecord | undefined {
  return loaded.app.getState().project?.tickets.find((each) => each.id === id);
}

/** `hacopa milestone list --json` holds what the state holds. */
async function expectCliAgrees(loaded: LoadedApp): Promise<void> {
  expect(await cliJson(loaded, ["milestone", "list"])).toEqual([...milestones(loaded)]);
  expect(await cliJson(loaded, ["ticket", "list"])).toEqual([
    ...(loaded.app.getState().project?.tickets ?? []),
  ]);
}

/** The text inside the dialog between the rows that hold `after` and, below it, `before`. */
function dialogText(frame: string, after: string, before: string): string {
  const shown = lines(frame);
  const from = rowOf(frame, after);
  const to = shown.findIndex((line, row) => row > from && line.includes(before));
  const top = shown.find((line) => line.includes("┌─New milestone") || line.includes("┌─Edit"));
  const left = top === undefined ? -1 : top.indexOf("┌");
  const right = top === undefined ? -1 : top.lastIndexOf("┐");
  return shown
    .slice(from + 1, to)
    .map((line) =>
      line
        .slice(left + 1, right)
        .replace(/│/g, "")
        .trim(),
    )
    .join(" ");
}

describe("the Milestones page", () => {
  test("is the header's third tab, and shows No milestones in a project with none", async () => {
    const loaded = await ticketsProject([{ title: "One", status: "To do" }]);
    const { frame, press, screens } = await mountMilestones(loaded);
    expect(lineWith(frame, "Tickets")).toMatch(/Docs +Tickets +Milestones +Plans/);
    expect(screens()).toEqual(["milestones"]);
    expect(frame).toContain("No milestones");
    const footer = footerOf(frame);
    expect(footer).toContain("n New");
    expect(footer).not.toContain("Edit");
    expect(footer).not.toContain("Delete");
    expect(footer).not.toContain("Open");
    expect(footer).not.toContain("Plan");
    // With nothing under the cursor, the keys that act on it do nothing.
    await press("e");
    await press("p");
    await press("DELETE");
    expect(screens()).toEqual(["milestones"]);
  });

  test("lists the milestones in order, each with its date or nothing, a bar and complete/tickets, or that it has no ticket", async () => {
    const loaded = await project();
    const { frame, setup } = await mountMilestones(loaded);
    expect(frame).not.toContain("Progress");
    const order = ["Alpha", "Beta", "Gamma"].map((name) => rowOf(frame, ` ${name} `));
    expect(order).toEqual([4, 5, 6]);
    expect(lineWith(frame, "Alpha")).toMatch(/Alpha +2026-12-01 [█░]{20} +1\/3 │/);
    expect(lineWith(frame, "Beta")).toMatch(/Beta +░{20} +0\/1 │/);
    expect(lineWith(frame, "Gamma")).toMatch(/Gamma +No tickets +│/);
    // One of three is done: a third of the bar, in the success colour, the rest in the border's.
    const alpha = lineWith(frame, "Alpha");
    const bar = columnOf(alpha, "█");
    expect(alpha.slice(alpha.indexOf("█"), alpha.indexOf("█") + BAR_WIDTH)).toBe(
      `${"█".repeat(7)}${"░".repeat(13)}`,
    );
    const cells = cellColours(setup.captureSpans(), rowOf(frame, "Alpha"));
    expect(cells[bar]?.fg).toBe(HACOPA.colours.success);
    expect(cells[bar + 7]?.fg).toBe(HACOPA.colours.border);
    expect(cursorLine(frame)).toContain("Alpha");
  });

  test("the table's last column ends one cell before its border", async () => {
    const loaded = await project();
    const { frame } = await mountMilestones(loaded);
    expect(lineWith(frame, "Alpha")).toEndWith("1/3 │");
  });

  test("the page and a milestone's screen draw only the theme's colours", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    expect(strayColours(page.setup.captureSpans(), HACOPA)).toEqual([]);
    await page.enter();
    expect(strayColours(page.setup.captureSpans(), HACOPA)).toEqual([]);
  });
});

describe("the Date column", () => {
  test("shows only while a milestone has a date, and gives its room to the names", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await cliJson(loaded, ["milestone", "date", await idArg(loaded, "milestone", "Alpha"), ""]);
    await page.press("r", { ctrl: true });
    const frame = await page.wait(() => milestones(loaded).every((each) => each.date === null));
    expect(cursorLine(frame)).toContain("Alpha");
    expect(unmark(lineWith(frame, "Alpha"))).toMatch(/^ │ +Alpha +[█░]{20} +1\/3 │$/);
    expect(frame).not.toContain("2026-12-01");
  });
});

describe("the form", () => {
  test("n creates a milestone with a date, last in the order, and selects it", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    let frame = await page.press("n");
    expect(page.screens()).toEqual(["milestones", "dialog"]);
    expect(frame).toContain("New milestone");
    await page.type("Delta");
    await page.field("Date");
    await page.type("2027-01-15");
    await page.press("s", { ctrl: true });
    frame = await page.wait(() => page.screens().length === 1);
    expect(names(loaded)).toEqual(["Alpha", "Beta", "Gamma", "Delta"]);
    expect(milestones(loaded).at(-1)?.date).toBe("2027-01-15");
    expect(cursorLine(frame)).toMatch(/Delta +2027-01-15 No tickets/);
    expect(loaded.app.getState().notice).toBe('milestone "Delta" created');
    await expectCliAgrees(loaded);
  });

  test("a milestone with no date is created with none", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("n");
    await page.type("Delta");
    await page.enter();
    await page.wait(() => page.screens().length === 1);
    expect(milestones(loaded).at(-1)).toMatchObject({ name: "Delta", date: null });
  });

  test("a bad date shows under the Date field, keeps the form open and creates nothing", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("n");
    await page.type("Delta");
    await page.field("Date");
    await page.type("2026-02-30");
    await page.press("s", { ctrl: true });
    const message = "a milestone date is a real day";
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "2026-02-30") + 1);
    expect(page.screens()).toEqual(["milestones", "dialog"]);
    expect(loaded.app.getState().notice).toBeNull();
    expect(names(loaded)).toEqual(["Alpha", "Beta", "Gamma"]);
    await expectCliAgrees(loaded);
  });

  test("a taken name shows under the Name field, keeps the form open, writes nothing and logs no name", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("n");
    await page.type("beta");
    await page.enter();
    const message = 'a milestone is already named "Beta"';
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "beta") + 1);
    expect(page.screens()).toEqual(["milestones", "dialog"]);
    expect(names(loaded)).toEqual(["Alpha", "Beta", "Gamma"]);
    const logged = logLines(loaded.logText());
    expect(logged.some((line) => line.code === "name-taken")).toBe(true);
    expect(loaded.logText()).not.toContain("Beta");
    expect(loaded.logText()).not.toContain("beta");
    await page.pressEscape();
    expect(page.screens()).toEqual(["milestones"]);
  });

  for (const width of [60, 135]) {
    test(`at ${width} columns, a long message wraps under its field and reads whole`, async () => {
      const loaded = await ticketsProject([], [], ["Milestone 7: plans for the release"]);
      const page = await mountMilestones(loaded, { width, height: 30 });
      const typed = "milestone 7: plans for the release";
      await page.press("n");
      await page.type(typed);
      await page.enter();
      const taken = 'a milestone is already named "Milestone 7: plans for the release"';
      let frame = await page.wait(() => page.setup.captureCharFrame().includes("a milestone is"));
      expect(dialogText(frame, typed, "Date")).toBe(taken);

      await page.erase(typed.length);
      await page.type("Delta");
      await page.field("Date");
      await page.type("2026-02-30");
      await page.press("s", { ctrl: true });
      const date = "a milestone date is a real day written as YYYY-MM-DD";
      frame = await page.wait(() => page.setup.captureCharFrame().includes("a milestone date"));
      expect(dialogText(frame, "2026-02-30", "Description")).toBe(date);
    });
  }

  test("e opens the form on the selected milestone; a rename and a new date are saved, and its tickets show the name", async () => {
    const loaded = await project();
    const [one = -1, two = -1] = loaded.ids;
    const before = ticket(loaded, one)?.etag;
    const page = await mountMilestones(loaded);
    let frame = await page.press("e");
    expect(frame).toContain("Edit milestone");
    expect(lines(frame)[rowOf(frame, "Date ") + 1]).toContain("2026-12-01");
    await page.erase("Alpha".length);
    await page.type("Launch");
    await page.field("Date");
    await page.erase("2026-12-01".length);
    await page.type("2027-03-01");
    await page.press("s", { ctrl: true });
    frame = await page.wait(() => page.screens().length === 1);
    expect(names(loaded)).toEqual(["Launch", "Beta", "Gamma"]);
    expect(cursorLine(frame)).toMatch(/Launch +2027-03-01/);
    expect(ticket(loaded, one)?.milestone).toBe("Launch");
    expect(ticket(loaded, two)?.milestone).toBe("Launch");
    expect(ticket(loaded, one)?.etag).not.toBe(before);
    expect(loaded.app.getState().notice).toBe('milestone "Launch" saved');
    await expectCliAgrees(loaded);
  });

  test("a blank date clears it", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("e");
    await page.field("Date");
    await page.erase("2026-12-01".length);
    await page.press("s", { ctrl: true });
    await page.wait(() => page.screens().length === 1);
    expect(milestones(loaded)[0]).toMatchObject({ name: "Alpha", date: null });
  });

  test("an edit with a bad date writes neither the name nor the date", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("e");
    await page.erase("Alpha".length);
    await page.type("Launch");
    await page.field("Date");
    await page.erase(2);
    await page.type("99");
    await page.press("s", { ctrl: true });
    const message = "a milestone date is a real day";
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "2026-12-99") + 1);
    expect(milestones(loaded)[0]).toMatchObject({ name: "Alpha", date: "2026-12-01" });
    await expectCliAgrees(loaded);
  });

  test("an edit to a taken name shows under the Name field and writes nothing", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("e");
    await page.erase("Alpha".length);
    await page.type("GAMMA");
    await page.enter();
    const message = 'a milestone is already named "Gamma"';
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "GAMMA") + 1);
    expect(names(loaded)).toEqual(["Alpha", "Beta", "Gamma"]);
    await expectCliAgrees(loaded);
  });

  test("a milestone deleted elsewhere: the save says so, and the page and the tickets drop it", async () => {
    const loaded = await project();
    const [one = -1] = loaded.ids;
    const page = await mountMilestones(loaded);
    await page.press("e");
    await deleteMilestone(loaded.handle, await idOf(loaded.handle, "milestone", "Alpha"));
    await page.field("Date");
    await page.erase(2);
    await page.type("24");
    await page.press("s", { ctrl: true });
    await page.wait(() => loaded.app.getState().notice === 'milestone "Alpha" was deleted');
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(names(loaded)).toEqual(["Beta", "Gamma"]);
    expect(ticket(loaded, one)?.milestone).toBeNull();
    // The form keeps what was typed, as the ticket form does.
    expect(page.screens()).toEqual(["milestones", "dialog"]);
    await page.pressEscape();
    expect(cursorLine(page.setup.captureCharFrame())).toContain("Beta");
    await expectCliAgrees(loaded);
  });
});

/** What another process changed on Alpha, and the name and date it then has. */
const OUTSIDE = [
  {
    what: "a rename",
    argv: (id: string) => ["milestone", "rename", id, "Renamed"],
    stored: { name: "Renamed", date: "2026-12-01" },
  },
  {
    what: "a date change",
    argv: (id: string) => ["milestone", "date", id, "2027-06-01"],
    stored: { name: "Alpha", date: "2027-06-01" },
  },
] as const;

type Outside = (typeof OUTSIDE)[number];

/**
 * The form on Alpha with its date typed as 2026-12-24, saved after another process changed the
 * milestone, with the conflict dialog open.
 */
async function conflicted(outside: Outside) {
  const loaded = await project();
  const page = await mountMilestones(loaded);
  await page.press("e");
  await page.field("Date");
  await page.erase(2);
  await page.type("24");
  await runElsewhere(loaded, outside.argv(await idArg(loaded, "milestone", "Alpha")));
  const stored = await cliJson(loaded, ["milestone", "show", outside.stored.name]);
  expect(stored).toMatchObject(outside.stored);
  await page.press("s", { ctrl: true });
  const frame = await page.wait(() => page.screens().length === 3);
  expect(frame).toContain("Milestone changed");
  expect(focusedButton(page.setup)).toBe("[ Keep editing ]");
  return { loaded, page, stored };
}

describe.each(OUTSIDE)("the form after $what elsewhere", (outside) => {
  test('"Overwrite" stores the form\'s values', async () => {
    const { loaded, page } = await conflicted(outside);
    await page.arrow("left");
    await page.arrow("left");
    expect(focusedButton(page.setup)).toBe("[ Overwrite ]");
    await page.enter();
    await page.wait(() => page.screens().length === 1);
    expect(milestones(loaded)[0]).toMatchObject({ name: "Alpha", date: "2026-12-24" });
    expect(ticket(loaded, loaded.ids[0] ?? -1)?.milestone).toBe("Alpha");
    expect(loaded.app.getState().notice).toBe('milestone "Alpha" saved');
    await expectCliAgrees(loaded);
  });

  test('"Reload" shows the stored values and writes nothing; a save then writes against them', async () => {
    const { loaded, page, stored } = await conflicted(outside);
    await page.arrow("left");
    expect(focusedButton(page.setup)).toBe("[ Reload ]");
    await page.enter();
    const frame = await page.wait(() => page.screens().length === 2);
    const text = dialogText(frame, "Edit milestone", "Save");
    expect(text).toContain(outside.stored.name);
    expect(text).toContain(outside.stored.date);
    expect(text).not.toContain("2026-12-24");
    expect(await cliJson(loaded, ["milestone", "show", outside.stored.name])).toEqual(stored);
    await page.field("Date");
    await page.erase(2);
    await page.type("15");
    await page.press("s", { ctrl: true });
    await page.wait(() => page.screens().length === 1);
    expect(milestones(loaded)[0]).toMatchObject({
      name: outside.stored.name,
      date: `${outside.stored.date.slice(0, -2)}15`,
    });
    await expectCliAgrees(loaded);
  });

  test('"Keep editing" writes nothing and goes back to the form as it was', async () => {
    const { loaded, page, stored } = await conflicted(outside);
    await page.enter();
    const frame = await page.wait(() => page.screens().length === 2);
    expect(dialogText(frame, "Edit milestone", "Save")).toContain("2026-12-24");
    expect(await cliJson(loaded, ["milestone", "show", outside.stored.name])).toEqual(stored);
    await page.press("s", { ctrl: true });
    expect(await page.wait(() => page.screens().length === 3)).toContain("Milestone changed");
  });
});

describe("the form's conflict dialog", () => {
  test.each(["Reload", "Overwrite"])(
    'a milestone deleted while it is open: "%s" says so, and the form keeps its values',
    async (choice) => {
      const { loaded, page } = await conflicted(OUTSIDE[1]);
      await runElsewhere(loaded, [
        "milestone",
        "delete",
        await idArg(loaded, "milestone", "Alpha"),
      ]);
      await page.arrow("left");
      if (choice === "Overwrite") await page.arrow("left");
      expect(focusedButton(page.setup)).toBe(`[ ${choice} ]`);
      await page.enter();
      const notice = 'milestone "Alpha" was deleted';
      const frame = await page.wait(() => loaded.app.getState().notice === notice);
      expect(page.screens()).toEqual(["milestones", "dialog"]);
      expect(dialogText(frame, "Edit milestone", "Save")).toContain("2026-12-24");
      expect(names(loaded)).toEqual(["Beta", "Gamma"]);
      await expectCliAgrees(loaded);
    },
  );
});

describe("moving", () => {
  test("shift+down and shift+up move the milestone, which stays under the cursor", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.shift("down");
    let frame = await page.wait(() => names(loaded)[1] === "Alpha");
    expect(names(loaded)).toEqual(["Beta", "Alpha", "Gamma"]);
    expect(cursorLine(frame)).toContain("Alpha");
    expect(rowOf(frame, "Alpha")).toBe(rowOf(frame, "Beta") + 1);
    await page.shift("down");
    frame = await page.wait(() => names(loaded)[2] === "Alpha");
    expect(cursorLine(frame)).toContain("Alpha");
    await expectCliAgrees(loaded);

    // At the end it stays where it is.
    await page.shift("down");
    // A refresh queues behind any write the key started, so one would have landed by now.
    await step(page.setup, () => loaded.app.actions.refresh());
    expect(names(loaded)).toEqual(["Beta", "Gamma", "Alpha"]);
    await expectCliAgrees(loaded);

    await page.shift("up");
    frame = await page.wait(() => names(loaded)[1] === "Alpha");
    expect(names(loaded)).toEqual(["Beta", "Alpha", "Gamma"]);
    expect(cursorLine(frame)).toContain("Alpha");
    await expectCliAgrees(loaded);
  });

  test("/ filters the milestones by name and date, with a count; escape leaves the field, then clears it", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    const query = () => loaded.app.getState().milestonesPage.query;
    expect(lineWith(page.frame, "Filter")).toContain("3 milestones");
    expect(footerOf(page.frame)).toContain("/ Filter");
    await page.press("/");
    await page.wait(() => page.setup.renderer.currentFocusedEditor !== null);
    const beta = await page.type("bet");
    expect(query()).toBe("bet");
    expect(lineWith(beta, "Filter")).toContain("1 of 3 milestones");
    expect(cursorLine(beta)).toContain("Beta");
    expect(beta).not.toContain(" Alpha ");
    await page.erase(3);
    const dated = await page.type("2026-12");
    expect(cursorLine(dated)).toContain("Alpha");
    expect(dated).not.toContain(" Beta ");
    const none = await page.type("x");
    expect(none).toContain("No milestone matches the filter");

    await page.pressEscape();
    expect(query()).toBe("2026-12x");
    // The table has focus again: a letter is a command, not text.
    await page.press("n");
    expect(page.screens()).toEqual(["milestones", "dialog"]);
    await page.pressEscape();
    const cleared = await page.pressEscape();
    expect(query()).toBe("");
    expect(lineWith(cleared, "Filter")).toContain("3 milestones");
  });

  test("up and down in the filter field move the cursor over the rows it keeps", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.press("/");
    await page.wait(() => page.setup.renderer.currentFocusedEditor !== null);
    await page.type("a");
    expect(cursorLine(await page.press("ARROW_DOWN"))).toContain("Beta");
    expect(cursorLine(await page.press("ARROW_DOWN"))).toContain("Gamma");
    expect(cursorLine(await page.press("ARROW_DOWN"))).toContain("Gamma");
    expect(cursorLine(await page.press("ARROW_UP"))).toContain("Beta");
    expect(loaded.app.getState().milestonesPage.query).toBe("a");
  });

  test("under a filter, a move passes the next milestone it shows, and a new one it hides clears it", async () => {
    const loaded = await project();
    await setMilestoneDate(
      loaded.handle,
      await idOf(loaded.handle, "milestone", "Gamma"),
      "2026-12-24",
    );
    await loaded.app.actions.refresh();
    const page = await mountMilestones(loaded);
    const filtered = await step(page.setup, () => loaded.app.actions.queryMilestones("2026"));
    expect(cursorLine(filtered)).toContain("Alpha");
    expect(filtered).not.toContain(" Beta ");
    await page.shift("down");
    const moved = await page.wait(() => names(loaded)[2] === "Alpha");
    expect(names(loaded)).toEqual(["Beta", "Gamma", "Alpha"]);
    expect(cursorLine(moved)).toContain("Alpha");
    await expectCliAgrees(loaded);

    await step(page.setup, () => loaded.app.actions.createMilestone("Delta", null, null));
    expect(loaded.app.getState().milestonesPage.query).toBe("");
    expect(cursorLine(await step(page.setup))).toContain("Delta");
  });

  test("the footer keeps the reorder keys where one of the two cannot act", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    expect(footerOf(page.frame)).toContain("⇧↑↓ Reorder");
    await page.arrow("down");
    await page.arrow("down");
    expect(footerOf(page.setup.captureCharFrame())).toContain("⇧↑↓ Reorder");
  });

  test("moves made in a row each see the one before", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.shift("down");
    await page.shift("down");
    await page.wait(() => names(loaded)[2] === "Alpha");
    expect(names(loaded)).toEqual(["Beta", "Gamma", "Alpha"]);
  });
});

describe("deleting", () => {
  test("asks, naming the tickets that lose the milestone, and deletes on yes", async () => {
    const loaded = await project();
    const [one = -1, two = -1, three = -1, , five = -1] = loaded.ids;
    const etags = [one, two, three].map((id) => ticket(loaded, id)?.etag);
    const page = await mountMilestones(loaded);
    let frame = await page.press("DELETE");
    expect(page.screens()).toEqual(["milestones", "dialog"]);
    expect(frame).toContain("Delete milestone");
    const body = rowOf(frame, "Delete Alpha?");
    expect(lines(frame)[body + 2]).toContain("3 tickets will lose the milestone:");
    expect(lines(frame)[body + 3]).toContain(`#${one} One`);
    expect(lines(frame)[body + 4]).toContain(`#${two} Two`);
    expect(lines(frame)[body + 5]).toContain(`#${five} Five`);
    expect(await focusConfirm(page.setup)).toBe("[ Delete ]");
    await page.enter();
    frame = await page.wait(() => page.screens().length === 1 && names(loaded).length === 2);
    expect(names(loaded)).toEqual(["Beta", "Gamma"]);
    for (const id of [one, two, five]) expect(ticket(loaded, id)?.milestone).toBeNull();
    expect(ticket(loaded, one)?.etag).not.toBe(etags[0]);
    expect(ticket(loaded, three)?.etag).toBe(etags[2]);
    expect(loaded.app.getState().notice).toBe('milestone "Alpha" deleted; 3 tickets left it');
    // The cursor stays on its row, now Beta's.
    expect(cursorLine(frame)).toContain("Beta");
    await expectCliAgrees(loaded);
  });

  test("a milestone with no ticket says so; escape deletes nothing", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.arrow("down");
    await page.arrow("down");
    const frame = await page.press("BACKSPACE");
    expect(lines(frame)[rowOf(frame, "Delete Gamma?") + 2]).toContain("No ticket is in it.");
    await page.pressEscape();
    expect(page.screens()).toEqual(["milestones"]);
    expect(names(loaded)).toEqual(["Alpha", "Beta", "Gamma"]);
    await expectCliAgrees(loaded);
  });
});

describe("the milestone screen", () => {
  test("shows the name, the date and the bar over the tickets in rank order with their statuses", async () => {
    const loaded = await project();
    const [one = -1, two = -1, , , five = -1] = loaded.ids;
    const page = await mountMilestones(loaded);
    const frame = await page.enter();
    expect(page.screens()).toEqual(["milestones", "milestone"]);
    const name = lines(frame).findIndex((line) => line.trim() === "Alpha");
    expect(lines(frame)[name + 1]).toContain("2026-12-01");
    expect(lines(frame)[name + 2]).toMatch(/[█░]{20} 1\/3/);
    const rows = [one, two, five].map((id) => rowOf(frame, ` ${id} `));
    expect(rows).toEqual([...rows].sort((a, b) => a - b));
    expect(lineWith(frame, " One ")).toMatch(/One +○ To do/);
    expect(lineWith(frame, " Two ")).toMatch(/Two +● Done/);
    expect(lineWith(frame, " Five ")).toMatch(/Five +. Backlog/);
    expect(frame).not.toContain(" Three ");
    expect(cursorLine(frame)).toContain("One");
  });

  test("the widest status keeps a gap before the border", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded, { width: 80, height: 30 });
    await page.arrow("down");
    const frame = await page.enter();
    expect(lineWith(frame, " Three ")).toMatch(/Three +. In progress {2}│$/);
  });

  test("an empty milestone's screen lays out as one with tickets, and offers no move", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.arrow("down");
    const full = await page.enter();
    await page.pressEscape();
    await page.arrow("down");
    const empty = await page.enter();
    expect(lineWith(empty, " Title ")).toBe(lineWith(full, " Title "));
    const message = lineWith(empty, "No tickets in this milestone");
    const [, , three = -1] = loaded.ids;
    expect(columnOf(message, "No tickets")).toBe(
      columnOf(lineWith(full, " Three "), String(three)),
    );
    expect(rowOf(empty, " Title ")).toBe(rowOf(full, " Title "));
    expect(footerOf(full)).toContain("↑↓ Move");
    expect(footerOf(empty)).not.toContain("Move");
  });

  test("enter opens a ticket's detail, and escape goes back to the ticket, then to the milestone", async () => {
    const loaded = await project();
    const [, two = -1, three = -1] = loaded.ids;
    const page = await mountMilestones(loaded);
    await page.arrow("down");
    await page.enter();
    let frame = await page.enter();
    expect(page.screens()).toEqual(["milestones", "milestone", "ticket"]);
    expect(frame).toContain(`#${three} Three`);
    await page.pressEscape();
    frame = await page.pressEscape();
    expect(page.screens()).toEqual(["milestones"]);
    expect(cursorLine(frame)).toContain("Beta");

    await page.arrow("up");
    await page.enter();
    await page.arrow("down");
    frame = await page.enter();
    expect(frame).toContain(`#${two} Two`);
    frame = await page.pressEscape();
    expect(page.screens()).toEqual(["milestones", "milestone"]);
    expect(cursorLine(frame)).toContain("Two");
    frame = await page.pressEscape();
    expect(cursorLine(frame)).toContain("Alpha");
  });

  test("a milestone with no ticket says so", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.arrow("down");
    await page.arrow("down");
    const frame = await page.enter();
    expect(frame).toContain("No tickets in this milestone");
    expect(frame).not.toContain("0/0");
    expect(frame).not.toContain("░");
    // enter has nothing to open.
    await page.enter();
    expect(page.screens()).toEqual(["milestones", "milestone"]);
  });

  test("a ticket's status changed in its detail shows on the screen and in the count", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.enter();
    await page.enter();
    await act(() => loaded.app.actions.changeTicketStatus(loaded.ids[0] ?? -1, "Done"));
    const frame = await page.pressEscape();
    expect(lineWith(frame, " One ")).toMatch(/One +● Done/);
    expect(frame).toMatch(/[█░]{20} 2\/3/);
  });
});

describe("a refresh after a write elsewhere", () => {
  test("shows the CLI's new, renamed, dated and moved milestones", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.arrow("down");
    await runElsewhere(loaded, ["milestone", "create", "Delta", "--date", "2027-02-01"]);
    await runElsewhere(loaded, [
      "milestone",
      "rename",
      await idArg(loaded, "milestone", "Beta"),
      "Second",
    ]);
    await runElsewhere(loaded, [
      "milestone",
      "move",
      await idArg(loaded, "milestone", "Gamma"),
      "--before",
      "Alpha",
    ]);
    await runElsewhere(loaded, [
      "milestone",
      "date",
      await idArg(loaded, "milestone", "Alpha"),
      "",
    ]);
    await runElsewhere(loaded, ["ticket", "update", String(loaded.ids[3]), "--milestone", "Delta"]);
    const frame = await page.refresh();
    expect(names(loaded)).toEqual(["Gamma", "Alpha", "Second", "Delta"]);
    const rows = ["Gamma", "Alpha", "Second", "Delta"].map((name) => rowOf(frame, ` ${name} `));
    expect(rows).toEqual([4, 5, 6, 7]);
    expect(lineWith(frame, "Alpha")).not.toContain("2026-12-01");
    expect(lineWith(frame, "Delta")).toMatch(/Delta +2027-02-01 ░{20} +0\/1/);
    expect(frame).not.toContain("Beta");
    // The cursor stays on its milestone, renamed and a row lower.
    expect(cursorLine(frame)).toContain("Second");
    await expectCliAgrees(loaded);
  });

  test("closes the screen of a milestone deleted elsewhere, saying so", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.enter();
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Alpha")]);
    const frame = await page.refresh();
    expect(page.screens()).toEqual(["milestones"]);
    expect(loaded.app.getState().notice).toBe('milestone "Alpha" was deleted');
    expect(cursorLine(frame)).toContain("Beta");
  });

  test("shows a milestone renamed elsewhere under its new name on its screen", async () => {
    const loaded = await project();
    const page = await mountMilestones(loaded);
    await page.enter();
    const other = await openProject(
      { id: loaded.fixture.id, name: loaded.fixture.name, folders: [] },
      loaded.fixture.env,
    );
    try {
      await renameMilestone(other, await idOf(other, "milestone", "Alpha"), "Launch");
    } finally {
      await other.close();
    }
    const frame = await page.refresh();
    expect(page.screens()).toEqual(["milestones", "milestone"]);
    expect(lines(frame).findIndex((line) => line.trim() === "Launch")).toBeGreaterThan(1);
    expect(lineWith(frame, " One ")).toMatch(/One +○ To do/);
  });
});
