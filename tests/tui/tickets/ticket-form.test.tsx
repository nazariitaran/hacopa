import { afterEach, describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { settle } from "../editing/fields.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, type LoadedApp } from "../state/helpers.ts";
import { focusedButton, lineWith } from "../widgets/helpers.tsx";
import {
  cliJson,
  mountTickets,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
  until,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

function topKind(loaded: LoadedApp): string | undefined {
  return loaded.app.getState().screens.at(-1)?.kind;
}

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
async function mountForm(loaded: LoadedApp, view: TicketView = "table") {
  const mounted = await mountTickets(mount, loaded, { view });
  const { setup } = mounted;
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
  const save = () => mounted.press("s", { ctrl: true });
  /** Empties the focused field. */
  const clear = async () => {
    const length = focusedText(mounted).length;
    for (let i = 0; i < length; i++) await mounted.press("END");
    for (let i = 0; i < length; i++) await mounted.press("BACKSPACE");
  };
  const closed = () => until(setup, () => topKind(loaded) !== "ticket-form");
  return { ...mounted, type, tab, save, clear, closed };
}

/** The form on the ticket under the cursor of the table, opened by `e`. */
async function editForm(loaded: LoadedApp, id: number) {
  const mounted = await mountForm(loaded);
  await step(mounted.setup, () => loaded.app.actions.selectTicket(id));
  const frame = await mounted.press("e");
  expect(topKind(loaded)).toBe("ticket-form");
  expect(loaded.app.getState().screens.at(-1)?.ticketId).toBe(id);
  return { ...mounted, frame };
}

describe("a new ticket", () => {
  test("every field typed is what `hacopa ticket show` prints, and the ticket is selected", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]), [], ["Alpha", "Beta"]);
    const form = await mountForm(loaded, "board");
    const opened = await form.press("n");
    expect(topKind(loaded)).toBe("ticket-form");
    expect(opened).toContain("New ticket");
    expect(lineWith(opened, "To do")).toBeDefined();

    await form.type("Fix the login page");
    await form.tab();
    await form.type("The form loses the name.");
    await form.enter();
    await form.type("Safari only.");
    await form.tab();
    await form.enter();
    await form.arrow("down");
    await form.enter();
    await form.tab();
    const milestones = await form.enter();
    expect(lineAfter(milestones, "Milestone ", 2)).toContain("None");
    expect(lineAfter(milestones, "Milestone ", 3)).toContain("Alpha");
    expect(lineAfter(milestones, "Milestone ", 4)).toContain("Beta");
    await form.arrow("down");
    await form.arrow("down");
    await form.enter();
    await form.tab();
    await form.type("ui, Auth, , UI ,auth,web");
    await form.tab();
    await form.type("ana");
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
    expect(loaded.app.getState().notice).toBe(`ticket ${id} created`);
    expect(frame).toContain("Fix the login page");
  });

  test("opens on the project's starting status", async () => {
    const loaded = await ticketsProject([]);
    await runElsewhere(loaded, ["status", "default", "In progress"]);
    expect(await loaded.app.actions.refresh()).toBe(true);
    const form = await mountForm(loaded, "backlog");
    const frame = await form.press("n");
    expect(lineWith(frame, "In progress")).toBeDefined();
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
    for (let i = 0; i < 7; i++) await form.tab();
    expect(focusedButton(form.setup)).toBe("[ Save ]");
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
    expect(lineWith(frame, "qnre?")).toBeDefined();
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
    await form.tab();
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
    expect(form.frame).toContain(`Edit ticket #${id}`);
    expect(focusedText(form)).toBe("Ticket 2");
    await form.clear();
    await form.type("Renamed");
    await form.enter();
    const table = await form.closed();
    expect(lineWith(table, "Renamed")).toBeDefined();
    expect((await shown(loaded, id)).title).toBe("Renamed");
    expect(loaded.app.getState().notice).toBe(`ticket ${id} saved`);

    const board = await form.press("1");
    expect(lineWith(board, "Renamed")).toBeDefined();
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
    for (let i = 0; i < 4; i++) await form.tab();
    expect(focusedText(form)).toBe("ui, web");
    await form.clear();
    await form.tab();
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
    for (const view of ["1", "2", "3"]) {
      await form.press(view);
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
    expect(lineWith(frame, `ticket ${id} does not exist`)).toBeDefined();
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
  for (let i = 0; i < 5; i++) await form.tab();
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
    expect(lineWith(reloaded, "Edit ticket")).toBeDefined();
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
    expect(lineAfter(frame, "Status")).toContain("Review");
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
      expect(lineWith(frame, notice)).toBeDefined();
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
    for (let i = 0; i < 5; i++) await form.tab();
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
    for (let i = 0; i < 5; i++) await form.tab();
    await form.type("   ");
    await form.save();
    const frame = await until(form.setup, () =>
      form.setup.captureCharFrame().includes("cannot be blank"),
    );
    expect(lineAfter(frame, "Assignee", 2)).toContain("assignee cannot be blank");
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
    await form.arrow("right");
    expect(focusedButton(form.setup)).toBe("[ Keep editing ]");
    await form.enter();
    expect(topKind(loaded)).toBe("ticket-form");
    await form.type(" more");
    expect(focusedText(form)).toBe("Draft more");

    await form.pressEscape();
    expect(focusedButton(form.setup)).toBe("[ Discard ]");
    await form.enter();
    expect(topKind(loaded)).toBe("tickets");
    expect(await listed(loaded)).toHaveLength(1);
  });
});
