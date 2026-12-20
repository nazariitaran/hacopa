import { afterEach, describe, expect, test } from "bun:test";
import { act } from "react";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { settle } from "../editing/fields.tsx";
import { atCursor, cursorRow, tabToField } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, type LoadedApp, topKind } from "../state/helpers.ts";
import { focusConfirm, focusedButton, lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  cliJson,
  mountTickets,
  runElsewhere,
  selectedId,
  spread,
  tabToButton,
  ticketsProject,
  until,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

async function shown(loaded: LoadedApp, id: number): Promise<TicketRecord> {
  return (await cliJson(loaded, ["ticket", "show", String(id)])) as TicketRecord;
}

async function listed(loaded: LoadedApp): Promise<TicketRecord[]> {
  return (await cliJson(loaded, ["ticket", "list"])) as TicketRecord[];
}

/** The text of the focused field. */
function focusedText(mounted: { setup: { renderer: { currentFocusedEditor: unknown } } }): string {
  const editor = mounted.setup.renderer.currentFocusedEditor as { plainText: string } | null;
  return editor?.plainText ?? "";
}

/** The line `below` lines under the first one that holds `label`. */
function lineAfter(frame: string, label: string, below = 1): string {
  const lines = frame.split("\n");
  return lines[lines.findIndex((line) => line.includes(label)) + below] ?? "";
}

/** The app over the Tickets page on `view`, with the keys a form test uses. */
async function mountForm(
  loaded: LoadedApp,
  view: TicketView = "table",
  size: { width?: number; height?: number } = {},
) {
  const mounted = await mountTickets(mount, loaded, { view, ...size });
  const { setup } = mounted;
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
  const toField = (label: string) => tabToField(setup, label);
  const save = () => mounted.press("s", { ctrl: true });
  /** Empties the focused field. */
  const clear = async () => {
    const length = focusedText(mounted).length;
    for (let i = 0; i < length; i++) await mounted.press("END");
    for (let i = 0; i < length; i++) await mounted.press("BACKSPACE");
  };
  const closed = () => until(setup, () => topKind(loaded) !== "ticket-form");
  return { ...mounted, type, tab, toField, save, clear, closed };
}

/** The form on the ticket under the cursor of the table, opened by `e`. */
async function editForm(
  loaded: LoadedApp,
  id: number,
  size: { width?: number; height?: number } = {},
) {
  const mounted = await mountForm(loaded, "table", size);
  await step(mounted.setup, () => loaded.app.actions.selectTicket(id));
  const frame = await mounted.press("e");
  expect(topKind(loaded)).toBe("ticket-form");
  expect(loaded.app.getState().screens.at(-1)?.ticketId).toBe(id);
  return { ...mounted, frame };
}

describe("at 80x24", () => {
  test("a title that fits shows from its start, and every field and button is on the page", async () => {
    const title = "M5-1 Comment anchoring, careful re-anchoring across edits and pages ok";
    expect(title).toHaveLength(70);
    const loaded = await ticketsProject([{ title, status: "To do" }]);
    const form = await editForm(loaded, 1, { width: 80, height: 24 });
    const frame = await step(form.setup);
    expect(frame).toContain(`┃${title}`);
    for (const shown of ["Status", "Assignee", "Milestone", "Tags", "Depends on", "Description"]) {
      expect(frame).toContain(shown);
    }
    expect(lines(frame)[2]?.trim()).toBe("Edit #1");
    expect(frame).toContain("[ Save ]");
    expect(frame).not.toContain("↓ More below");
  });
});

describe("from 100 columns", () => {
  test("the properties stand beside the description, with the picked tickets listed", async () => {
    const loaded = await ticketsProject([
      { title: "Blocker" },
      { title: "Other" },
      { title: "Main", description: "Body", dependsOn: [1, 2] },
    ]);
    const form = await editForm(loaded, 3, { width: 120, height: 32 });
    const frame = await step(form.setup);
    expect(lineWith(frame, "Description")).toMatch(/Description ─+ │ Status/);
    const all = frame.split("\n");
    const heading = rowOf(frame, "Depends on");
    expect(all[heading + 1]).toContain("│ #1 Blocker");
    expect(all[heading + 2]).toContain("│ #2 Other");
    expect(all[heading + 3]).toContain("│ Change…");
    // The description takes the rows down to the foot of the page.
    expect(lineWith(frame, "[ Save ]")).toContain("│");
    expect(rowOf(frame, "[ Save ]")).toBe(32 - 3);
  });

  test("more picked tickets than fit are counted, and Save stays on the page", async () => {
    const many = Array.from({ length: 30 }, (_, i) => i + 1);
    const loaded = await ticketsProject([
      ...spread(30, ["To do"]),
      { title: "Many", dependsOn: many },
    ]);
    const form = await editForm(loaded, 31, { width: 100, height: 24 });
    const frame = await step(form.setup);
    expect(frame).toContain("│ #1 Ticket 1");
    expect(frame).toMatch(/│ and \d+ more/);
    expect(frame).toContain("│ Change…");
    expect(rowOf(frame, "[ Save ]")).toBe(24 - 3);
  });

  test("a refusal under a field takes its rows from the listed tickets, not from Save", async () => {
    const many = Array.from({ length: 30 }, (_, i) => i + 1);
    const long = "Waiting for somebody else to look at all of this once again";
    const loaded = await ticketsProject([
      ...spread(30, ["To do"]),
      { title: "Many", status: "To do", dependsOn: many },
    ]);
    await runElsewhere(loaded, ["status", "rename", "In progress", long]);
    await loaded.app.actions.refresh();
    const form = await editForm(loaded, 31, { width: 100, height: 24 });
    await form.toField("Status");
    await form.enter();
    await form.arrow("down");
    await form.enter();
    await runElsewhere(loaded, ["status", "rename", long, "Gone"]);
    await form.save();
    const frame = await until(form.setup, () =>
      form.setup.captureCharFrame().includes("no status is named"),
    );
    expect(rowOf(frame, "[ Save ]")).toBe(24 - 3);
  });

  test("a resize across 100 columns keeps what was typed, and focus on its field", async () => {
    const loaded = await ticketsProject([]);
    const form = await mountForm(loaded);
    await form.press("n");
    await form.type("Kept title");
    await form.toField("Description");
    await form.type("Kept body");
    const narrow = await step(form.setup, () => form.setup.resize(80, 24));
    expect(narrow).toContain("Kept title");
    expect(narrow).toContain("Kept body");
    // The narrow form orders its fields otherwise.
    await form.type(" and more");
    await form.save();
    await form.closed();
    const [ticket] = await listed(loaded);
    expect(ticket?.title).toBe("Kept title");
    expect(ticket?.description).toContain("Kept body");
    expect(ticket?.description).toContain(" and more");
  });
});

describe("a new ticket", () => {
  test("every field typed is what `hacopa ticket show` prints, and the ticket is selected", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]), [], ["Alpha", "Beta"]);
    const form = await mountForm(loaded, "board");
    const opened = await form.press("n");
    expect(topKind(loaded)).toBe("ticket-form");
    expect(opened).toContain("New ticket");
    lineWith(opened, "To do");

    await form.type("Fix the login page");
    await form.toField("Description");
    await form.type("The form loses the name.");
    await form.enter();
    await form.type("Safari only.");
    await form.toField("Status");
    await form.enter();
    await form.arrow("down");
    await form.enter();
    await form.toField("Milestone");
    const milestones = await form.enter();
    expect(lineAfter(milestones, "Milestone ", 1)).toContain("None");
    expect(lineAfter(milestones, "Milestone ", 2)).toContain("Alpha");
    expect(lineAfter(milestones, "Milestone ", 3)).toContain("Beta");
    await form.arrow("down");
    await form.arrow("down");
    await form.enter();
    await form.toField("Assignee");
    await form.type("ana");
    await form.toField("Tags");
    await form.type("ui, Auth, , UI ,auth,web");
    await form.save();
    const frame = await form.closed();

    const id = selectedId(loaded.app) ?? -1;
    expect(id).toBeGreaterThan(loaded.ids.at(-1) ?? 0);
    const ticket = await shown(loaded, id);
    expect(ticket.title).toBe("Fix the login page");
    expect(ticket.description).toBe("The form loses the name.\nSafari only.");
    expect(ticket.status).toBe("In progress");
    expect([...ticket.tags].sort()).toEqual(["Auth", "ui", "web"]);
    expect(ticket.assignee).toBe("ana");
    expect(ticket.milestone).toBe("Beta");
    expect((await listed(loaded)).map((each) => each.id).at(-1)).toBe(id);
    expect(topKind(loaded)).toBe("tickets");
    expect(loaded.app.getState().notice).toBe(`#${id} created`);
    expect(frame).toContain("Fix the login page");
  });

  test("opens on the project's starting status", async () => {
    const loaded = await ticketsProject([]);
    await runElsewhere(loaded, ["status", "default", "In progress"]);
    expect(await loaded.app.actions.refresh()).toBe(true);
    const form = await mountForm(loaded, "backlog");
    const frame = await form.press("n");
    lineWith(frame, "In progress");
    await form.type("Only a title");
    await form.enter();
    await form.closed();
    const [ticket] = await listed(loaded);
    expect(ticket?.status).toBe("In progress");
    expect(ticket?.description).toBeNull();
    expect(ticket?.tags).toEqual([]);
    expect(ticket?.assignee).toBeNull();
  });

  test("an empty title shows a message under the field and writes nothing", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const form = await mountForm(loaded);
    await form.press("n");
    await form.type("   ");
    const before = databaseHash(database);
    const frame = await form.save();
    expect(frame).toContain("a ticket title cannot be blank");
    expect(topKind(loaded)).toBe("ticket-form");
    expect(databaseHash(database)).toBe(before);
    expect(await listed(loaded)).toHaveLength(1);
  });

  test("the Save button saves", async () => {
    const loaded = await ticketsProject([]);
    const form = await mountForm(loaded);
    await form.press("n");
    await form.type("By the button");
    await tabToButton(form.setup, "[ Save ]");
    await form.enter();
    await form.closed();
    expect((await listed(loaded)).map((ticket) => ticket.title)).toEqual(["By the button"]);
  });

  test("a status renamed elsewhere is refused under the Status field, and nothing is written", async () => {
    const loaded = await ticketsProject([]);
    const form = await mountForm(loaded);
    await form.press("n");
    await form.type("Late");
    await runElsewhere(loaded, ["status", "rename", "To do", "Ready"]);
    await form.save();
    const frame = await until(form.setup, () =>
      form.setup.captureCharFrame().includes('no status is named "To do"'),
    );
    const lines = frame.split("\n");
    const status = lines.findIndex((line) => line.includes("Status"));
    const message = lines.findIndex((line) => line.includes('no status is named "To do"'));
    expect(message).toBeGreaterThan(status);
    expect(message).toBeLessThan(lines.findIndex((line) => line.includes("Tags")));
    expect(topKind(loaded)).toBe("ticket-form");
    expect(await listed(loaded)).toEqual([]);
  });
});

describe("the keys in a field", () => {
  test("typing q, n, r, e and ? in the title types the letters", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const form = await mountForm(loaded);
    await form.press("n");
    const frame = await form.type("qnre?");
    expect(focusedText(form)).toBe("qnre?");
    lineWith(frame, "qnre?");
    expect(form.ran).toEqual([]);
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual([
      "tickets",
      "ticket-form",
    ]);
  });

  test("a multi-line paste keeps its newlines in the description and loses them in the title", async () => {
    const loaded = await ticketsProject([]);
    const form = await mountForm(loaded);
    await form.press("n");
    form.clipboard.setHostText("one\ntwo");
    await form.press("v", { ctrl: true });
    await settle(form.setup);
    expect(focusedText(form)).toBe("onetwo");
    await form.toField("Description");
    await form.press("v", { ctrl: true });
    await settle(form.setup);
    expect(focusedText(form)).toBe("one\ntwo");
    await form.save();
    await form.closed();
    const [ticket] = await listed(loaded);
    expect([ticket?.title, ticket?.description]).toEqual(["onetwo", "one\ntwo"]);
  });
});

describe("an edit", () => {
  test("a new title shows in the views, the detail and the CLI", async () => {
    const loaded = await ticketsProject(spread(3, ["To do"]));
    const id = loaded.ids[1] ?? -1;
    const form = await editForm(loaded, id);
    lineWith(form.frame, `Edit #${id}`);
    expect(focusedText(form)).toBe("Ticket 2");
    await form.clear();
    await form.type("Renamed");
    await form.enter();
    const table = await form.closed();
    lineWith(table, "Renamed");
    expect((await shown(loaded, id)).title).toBe("Renamed");
    expect(loaded.app.getState().notice).toBe(`#${id} saved`);

    const board = await form.press("[");
    lineWith(board, "Renamed");
    await form.enter();
    expect(topKind(loaded)).toBe("ticket");
    await form.press("e");
    expect(topKind(loaded)).toBe("ticket-form");
    await form.clear();
    await form.type("From the detail");
    await form.save();
    const detail = await form.closed();
    expect(topKind(loaded)).toBe("ticket");
    expect(detail).toContain(`#${id} From the detail`);
    expect((await shown(loaded, id)).title).toBe("From the detail");
  });

  test("only the changed fields are sent: tags and assignee cleared, the rest kept", async () => {
    const loaded = await ticketsProject([
      { title: "Tagged", tags: ["ui", "web"], assignee: "ana", description: "Kept" },
    ]);
    const id = loaded.ids[0] ?? -1;
    const form = await editForm(loaded, id);
    await form.toField("Assignee");
    expect(focusedText(form)).toBe("ana");
    await form.clear();
    await form.toField("Tags");
    expect(focusedText(form)).toBe("ui, web");
    await form.clear();
    await form.save();
    await form.closed();
    const ticket = await shown(loaded, id);
    expect([ticket.title, ticket.description, ticket.tags, ticket.assignee]).toEqual([
      "Tagged",
      "Kept",
      [],
      null,
    ]);
  });

  test("a save with no change closes the form and writes nothing", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const form = await editForm(loaded, loaded.ids[0] ?? -1);
    const before = databaseHash(database);
    await form.save();
    await form.closed();
    expect(topKind(loaded)).toBe("tickets");
    expect(databaseHash(database)).toBe(before);
  });

  test("`e` and `n` open the form from every view", async () => {
    const loaded = await ticketsProject(spread(2, ["Backlog", "To do"]));
    const form = await mountForm(loaded);
    const views: string[] = [];
    for (let turn = 0; turn < 3; turn++) {
      await form.press("]");
      views.push(loaded.app.getState().ticketsPage.view);
      await form.press("e");
      expect(topKind(loaded)).toBe("ticket-form");
      expect(loaded.app.getState().screens.at(-1)?.ticketId).toBeDefined();
      await form.pressEscape();
      expect(topKind(loaded)).toBe("tickets");
      await form.press("n");
      expect(topKind(loaded)).toBe("ticket-form");
      expect(loaded.app.getState().screens.at(-1)?.ticketId).toBeUndefined();
      await form.pressEscape();
      expect(topKind(loaded)).toBe("tickets");
    }
    expect(views).toEqual(["backlog", "board", "table"]);
  });

  test("a ticket deleted elsewhere keeps the form and its values; the save says why", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const id = loaded.ids[0] ?? -1;
    const form = await editForm(loaded, id);
    await form.type(" typed");
    await runElsewhere(loaded, ["ticket", "delete", String(id)]);
    await step(form.setup, () => loaded.app.actions.refresh());
    expect(topKind(loaded)).toBe("ticket-form");
    expect(focusedText(form)).toBe("Ticket 1 typed");
    await form.save();
    const frame = await until(form.setup, () => loaded.app.getState().notice !== null);
    lineWith(frame, `ticket ${id} does not exist`);
    expect(topKind(loaded)).toBe("ticket-form");
    expect(focusedText(form)).toBe("Ticket 1 typed");
  });

  test("`e` with no ticket under the cursor does nothing", async () => {
    const loaded = await ticketsProject([]);
    const form = await mountForm(loaded);
    await form.press("e");
    expect(topKind(loaded)).toBe("tickets");
  });
});

/**
 * The form on ticket 1 with its assignee typed, saved after another process changed the ticket (its
 * title to X unless `outside` says otherwise), with the conflict dialog open.
 */
async function conflicted(
  outside: (loaded: LoadedApp, id: number) => Promise<unknown> = (loaded, id) =>
    runElsewhere(loaded, ["ticket", "update", String(id), "--title", "X"]),
) {
  const loaded = await ticketsProject(spread(1, ["To do"]));
  const id = loaded.ids[0] ?? -1;
  const form = await editForm(loaded, id);
  await form.toField("Assignee");
  await form.type("ana");
  await outside(loaded, id);
  const stored = await shown(loaded, id);
  await form.save();
  const frame = await until(form.setup, () => topKind(loaded) === "dialog");
  expect(frame).toContain("Ticket changed");
  expect(focusedButton(form.setup)).toBe("[ Keep editing ]");
  return { loaded, id, form, stored };
}

describe("a ticket changed elsewhere after the form loaded it", () => {
  test('"Overwrite" stores the form\'s values', async () => {
    const { loaded, id, form } = await conflicted();
    await form.arrow("left");
    await form.arrow("left");
    expect(focusedButton(form.setup)).toBe("[ Overwrite ]");
    await form.enter();
    await form.closed();
    const ticket = await shown(loaded, id);
    expect([ticket.title, ticket.assignee]).toEqual(["Ticket 1", "ana"]);
    expect(loaded.app.getState().project?.tickets[0]?.etag).toBe(ticket.etag);
  });

  test('"Reload" shows X in the form and writes nothing', async () => {
    const { loaded, id, form, stored } = await conflicted();
    await form.arrow("left");
    expect(focusedButton(form.setup)).toBe("[ Reload ]");
    await form.enter();
    await until(form.setup, () => topKind(loaded) === "ticket-form");
    const reloaded = await until(form.setup, () => focusedText(form) === "X");
    lineWith(reloaded, `Edit #${id}`);
    expect(reloaded).not.toContain("ana");
    expect(await shown(loaded, id)).toEqual(stored);
    await form.type("Y");
    await form.save();
    await form.closed();
    expect((await shown(loaded, id)).title).toBe("XY");
  });

  test('"Keep editing" writes nothing and goes back to the form as it was', async () => {
    const { loaded, id, form, stored } = await conflicted();
    await form.enter();
    await until(form.setup, () => topKind(loaded) === "ticket-form");
    expect(focusedText(form)).toBe("ana");
    expect(await shown(loaded, id)).toEqual(stored);
  });
});

describe("after the conflict dialog", () => {
  test('a status added elsewhere and given to the ticket shows in the Status field after "Reload"', async () => {
    const { loaded, id, form } = await conflicted(async (loaded, id) => {
      await runElsewhere(loaded, ["status", "add", "Review", "--category", "started"]);
      await runElsewhere(loaded, ["ticket", "update", String(id), "--status", "Review"]);
    });
    await form.arrow("left");
    await form.enter();
    await until(form.setup, () => topKind(loaded) === "ticket-form");
    const frame = await until(form.setup, () => focusedText(form) === "Ticket 1");
    expect(lineAfter(frame, "Status", 0)).toContain("Review");
    expect(loaded.app.getState().project?.statuses.map((status) => status.name)).toContain(
      "Review",
    );
    await form.type(" again");
    await form.save();
    await form.closed();
    const ticket = await shown(loaded, id);
    expect([ticket.title, ticket.status]).toEqual(["Ticket 1 again", "Review"]);
  });

  test.each(["Reload", "Overwrite"])(
    'a ticket deleted while the dialog is open: "%s" says so, and the form keeps its values',
    async (choice) => {
      const { loaded, id, form } = await conflicted();
      await runElsewhere(loaded, ["ticket", "delete", String(id)]);
      await form.arrow("left");
      if (choice === "Overwrite") await form.arrow("left");
      expect(focusedButton(form.setup)).toBe(`[ ${choice} ]`);
      await form.enter();
      const notice = `ticket ${id} does not exist`;
      const frame = await until(form.setup, () => loaded.app.getState().notice === notice);
      lineWith(frame, notice);
      expect(topKind(loaded)).toBe("ticket-form");
      expect(focusedText(form)).toBe("ana");
      expect(loaded.app.getState().project?.tickets).toEqual([]);
      expect(await listed(loaded)).toEqual([]);
    },
  );

  test('`escape` right after "Reload" closes the form without asking', async () => {
    const { loaded, form } = await conflicted();
    await form.arrow("left");
    await form.enter();
    await until(form.setup, () => focusedText(form) === "X");
    await form.pressEscape();
    expect(topKind(loaded)).toBe("tickets");
  });
});

describe("messages under the fields", () => {
  test("a refused blank title does not come back when a later save meets a conflict or a deleted ticket", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const id = loaded.ids[0] ?? -1;
    const form = await editForm(loaded, id);
    await form.clear();
    expect(await form.save()).toContain("a ticket title cannot be blank");
    await form.type("Valid");
    await form.toField("Assignee");
    await form.type("ana");

    await runElsewhere(loaded, ["ticket", "update", String(id), "--title", "X"]);
    await form.save();
    await until(form.setup, () => topKind(loaded) === "dialog");
    await form.enter();
    await until(form.setup, () => topKind(loaded) === "ticket-form");
    let frame = await step(form.setup);
    expect(frame).not.toContain("cannot be blank");
    expect(focusedText(form)).toBe("ana");

    await runElsewhere(loaded, ["ticket", "delete", String(id)]);
    await form.save();
    const notice = `ticket ${id} does not exist`;
    frame = await until(form.setup, () => loaded.app.getState().notice === notice);
    expect(frame).not.toContain("cannot be blank");
    expect(focusedText(form)).toBe("ana");
  });

  test("an assignee of spaces is refused under the Assignee field, and nothing is written", async () => {
    const loaded = await ticketsProject([]);
    const form = await mountForm(loaded);
    await form.press("n");
    await form.type("Spaces");
    await form.toField("Assignee");
    await form.type("   ");
    await form.save();
    const frame = await until(form.setup, () =>
      form.setup.captureCharFrame().includes("cannot be blank"),
    );
    expect(lineAfter(frame, "Assignee")).toContain("assignee cannot be blank");
    expect(topKind(loaded)).toBe("ticket-form");
    expect(await listed(loaded)).toEqual([]);
  });
});

describe("escape", () => {
  test("on an unchanged form it closes", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const form = await editForm(loaded, loaded.ids[0] ?? -1);
    await form.pressEscape();
    expect(topKind(loaded)).toBe("tickets");
  });

  test("on a changed form it asks; keep editing goes back with focus where it was", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const form = await mountForm(loaded);
    await form.press("n");
    await form.type("Draft");
    const frame = await form.pressEscape();
    expect(topKind(loaded)).toBe("dialog");
    expect(frame).toContain("Discard the changes?");
    expect(focusedButton(form.setup)).toBe("[ Keep editing ]");
    await form.enter();
    expect(topKind(loaded)).toBe("ticket-form");
    await form.type(" more");
    expect(focusedText(form)).toBe("Draft more");

    await form.pressEscape();
    expect(await focusConfirm(form.setup, "Keep editing")).toBe("[ Discard ]");
    await form.enter();
    expect(topKind(loaded)).toBe("tickets");
    expect(await listed(loaded)).toHaveLength(1);
  });
});

/** The rows of the page area: below the header, above the notice line. */
const PAGE_TOP = 2;

/**
 * The focused part as `label: what it shows`, or a button, once all of it is inside the page area.
 * A field's label stands before it on its row, but the description's heads the text area.
 */
function focusedPart(mounted: { setup: Mounted }, height: number): string {
  const { setup } = mounted;
  const focused = setup.renderer.currentFocusedRenderable;
  if (focused === null) return "nothing";
  const frame = setup.captureCharFrame();
  if (focused.y < PAGE_TOP || focused.y + focused.height > height - 2) {
    return `off the page at row ${focused.y}`;
  }
  const row = [...(lines(frame)[focused.y] ?? "")];
  const shown = row
    .slice(focused.x, focused.x + focused.width)
    .join("")
    .trim();
  if (shown.startsWith("[")) return focusedButton(setup);
  const labels = /Title|Status|Milestone|Assignee|Tags|Depends on|Blocks/g;
  const before = row.slice(0, focused.x).join("").match(labels);
  const label = focused.height > 1 ? "Description" : (before?.at(-1) ?? "no label");
  return `${label}: ${shown}`;
}

describe("a form on a short screen", () => {
  // Row by row, as the narrow form shows them.
  const WALK = [
    "Title: Check B",
    "Status: Done",
    "Assignee: ana",
    "Milestone: Gamma",
    "Tags: ui",
    "Depends on: #1 Blocker",
    "Blocks: None",
    "Description: Line one",
    "[ Save ]",
    "[ Cancel ]",
  ];

  for (const height of [24, 16]) {
    test(`at 80x${height}, tab and shift+tab reach each field and button on the page`, async () => {
      const loaded = await ticketsProject(
        [
          { title: "Blocker" },
          {
            title: "Check B",
            description: "Line one",
            status: "Done",
            milestone: "Gamma",
            tags: ["ui"],
            assignee: "ana",
            dependsOn: [1],
          },
        ],
        [],
        ["Gamma"],
      );
      const form = await editForm(loaded, loaded.ids[1] ?? -1, { width: 80, height });
      // A select ends in ▾ and a picker in ▸.
      const walked = (shown: string) => shown.replace(/\s+[▾▸]$/, "");
      const forth = [walked(focusedPart(form, height))];
      for (let i = 1; i < WALK.length; i++) {
        await form.tab();
        forth.push(walked(focusedPart(form, height)));
      }
      expect(forth).toEqual(WALK);
      const back = [];
      for (let i = 1; i < WALK.length; i++) {
        await form.tab(true);
        back.push(walked(focusedPart(form, height)));
      }
      expect(back).toEqual(WALK.slice(0, -1).reverse());
    });
  }

  for (const height of [24, 16]) {
    test(`at 80x${height}, an open Status or Milestone list keeps every option it moves to on the page`, async () => {
      const seven = Array.from({ length: 7 }, (_, i) => `Milestone ${i + 1}`);
      const loaded = await ticketsProject(
        [{ title: "Check B", status: "In progress", milestone: "Milestone 4" }],
        [],
        seven,
      );
      const form = await editForm(loaded, loaded.ids[0] ?? -1, { width: 80, height });
      const lists = [
        { label: "Status", names: ["Backlog", "To do", "In progress", "Done"], start: 2 },
        { label: "Milestone", names: ["None", ...seven], start: 4 },
      ];
      for (const list of lists) {
        await form.toField(list.label);
        // The list scrolls to its cursor once its rows are measured, on the frame after it opens.
        await act(async () => form.setup.mockInput.pressEnter());
        await act(async () => form.setup.renderOnce());
        let frame = await step(form.setup);
        const seen: string[] = [];
        const look = () => {
          const row = cursorRow(frame);
          if (row < PAGE_TOP || row >= height - 2) return `off the page at row ${row}`;
          return /^(.*?)(?: {2,}|$)/.exec(atCursor(frame))?.[1] ?? "";
        };
        seen.push(look());
        for (let i = 0; i < list.start; i++) {
          frame = await form.arrow("up");
          seen.push(look());
        }
        for (let i = 1; i < list.names.length; i++) {
          frame = await form.arrow("down");
          seen.push(look());
        }
        expect(seen).toEqual([
          ...list.names.slice(0, list.start + 1).reverse(),
          ...list.names.slice(1),
        ]);
        await form.pressEscape();
      }
    });
  }

  test("at 80x12, a description taller than the page keeps its cursor on the page", async () => {
    const height = 12;
    const description = Array.from({ length: 8 }, (_, i) => `Line ${i + 1}`).join("\n");
    const loaded = await ticketsProject([{ title: "Check B", description }]);
    const form = await editForm(loaded, loaded.ids[0] ?? -1, { width: 80, height });
    await form.toField("Description");
    /** The line the text area's cursor is on, once it is inside the form's rows of the page. */
    const caret = () => {
      const editor = form.setup.renderer.currentFocusedEditor as unknown as {
        x: number;
        y: number;
        width: number;
        visualCursor: { visualRow: number };
      };
      const frame = form.setup.captureCharFrame();
      const row = editor.y + editor.visualCursor.visualRow;
      if (row < PAGE_TOP || row >= height - 2) {
        return `off the page at row ${row}`;
      }
      return [...(lines(frame)[row] ?? "")]
        .slice(editor.x, editor.x + editor.width)
        .join("")
        .trim();
    };
    // The form follows the cursor on the frame after the one that moves it.
    const move = async (direction: "up" | "down") => {
      await form.arrow(direction);
      await step(form.setup);
    };
    const seen = [caret()];
    for (let i = 0; i < 7; i++) {
      await move("down");
      seen.push(caret());
    }
    expect(seen).toEqual(description.split("\n"));
    for (let i = 0; i < 7; i++) await move("up");
    expect(caret()).toBe("Line 1");
    expect(form.setup.captureCharFrame()).toContain("[ Save ]");
  });
});
