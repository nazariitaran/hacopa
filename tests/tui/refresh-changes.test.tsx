import { afterEach, describe, expect, test } from "bun:test";
import { ICONS } from "../../src/core/icons.ts";
import {
  addTicketComment,
  createPageThread,
  replyToPageThread,
} from "../../src/service/comments.ts";
import type { ProjectHandle } from "../../src/service/handle.ts";
import { createPage, writePageBody } from "../../src/service/pages.ts";
import { createTicket, updateTicket } from "../../src/service/tickets.ts";
import { setUserSetting } from "../../src/service/user-settings.ts";
import type { PlainScreenKind } from "../../src/tui/state/app-state.ts";
import { mountApp } from "./commands/harness.tsx";
import { until } from "./frame.ts";
import { mountPerTest, step } from "./render.ts";
import { anchorFor, closeHandles, loadedApp } from "./state/helpers.ts";
import { runElsewhere } from "./tickets/helpers.tsx";
import { cellColours, columnOf, lines, lineWith, rowOf, strayColours } from "./widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const MARK = ICONS.unicode.changed;

/** Tickets 1 to 3 to do, 4 and 5 in the backlog. */
async function fiveTickets(handle: ProjectHandle): Promise<void> {
  await createTicket(handle, { title: "Untouched active", status: "To do" });
  await createTicket(handle, { title: "Will update", status: "To do" });
  await createTicket(handle, { title: "Will get comment", status: "To do" });
  await createTicket(handle, { title: "Untouched backlog", status: "Backlog" });
  await createTicket(handle, { title: "Updated backlog", status: "Backlog" });
}

const BODY = "Alpha beta gamma.";

/** Pages Untouched doc and Edited doc, the second with thread 1 on Alpha and thread 2 on gamma. */
async function twoPages(handle: ProjectHandle): Promise<void> {
  await createPage(handle, { name: "Untouched doc", folder: "", body: "Stay the same." });
  const doc = await createPage(handle, { name: "Edited doc", folder: "", body: BODY });
  await createPageThread(handle, doc.id, [anchorFor(BODY, "Alpha")], "Opening note", "Ada");
  await createPageThread(handle, doc.id, [anchorFor(BODY, "gamma")], "Quiet thread", "Ada", true);
}

/**
 * The app over `page` of a project `prepare` filled. The tests write through the project's handle,
 * which the app state does not see, as another hacopa's writes; `refresh` presses ctrl+r.
 */
async function mountProject(
  prepare: (handle: ProjectHandle) => Promise<void>,
  page: PlainScreenKind = "tickets",
) {
  const loaded = await loadedApp(0, prepare);
  loaded.app.actions.showPage(page);
  const { setup } = await mountApp(mount, {
    app: loaded.app,
    renderer: { width: 120, height: 32 },
  });
  await step(setup);
  const refresh = () => step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
  return { ...loaded, setup, refresh };
}

describe("after ctrl+r, a change made elsewhere is marked", () => {
  test("on the board: a card the CLI updated, commented on or created, in the warning colour, and no other", async () => {
    const project = await mountProject(fiveTickets);
    const { app, setup } = project;
    await runElsewhere(project, ["ticket", "update", "2", "--title", "Updated active"]);
    await runElsewhere(project, ["ticket", "comment", "add", "3", "--body", "Agent note"]);
    await runElsewhere(project, ["ticket", "create", "--title", "Brand new", "--status", "To do"]);
    const frame = await project.refresh();
    expect(app.getState().notice).toBeNull();
    expect(strayColours(setup.captureSpans(), app.getState().theme)).toEqual([]);
    expect(lineWith(frame, "#2 Updated active")).toContain(MARK);
    expect(lineWith(frame, "#3 Will get comment")).toContain(MARK);
    expect(lineWith(frame, "#6 Brand new")).toContain(MARK);
    expect(lineWith(frame, "#1 Untouched active")).not.toContain(MARK);
    const row = rowOf(frame, "#2 Updated active");
    const column = columnOf(lines(frame)[row] ?? "", MARK);
    expect(cellColours(setup.captureSpans(), row)[column]?.fg).toBe(
      app.getState().theme.colours.warning,
    );
  });

  test("on the table and the backlog: every ticket changed, a backlog one too, and no other", async () => {
    const project = await mountProject(fiveTickets);
    const { app, handle, setup } = project;
    await updateTicket(handle, 2, { title: "Updated active" });
    await addTicketComment(handle, 3, "Agent note", "Bot");
    await createTicket(handle, { title: "Brand new", status: "To do" });
    await updateTicket(handle, 5, { title: "Updated backlog title" });
    await project.refresh();

    let frame = await step(setup, () => app.actions.showTicketsView("table"));
    for (const changed of [
      "Updated active",
      "Will get comment",
      "Updated backlog title",
      "Brand new",
    ]) {
      expect(lineWith(frame, changed)).toContain(MARK);
    }
    expect(lineWith(frame, "Untouched active")).not.toContain(MARK);
    expect(lineWith(frame, "Untouched backlog")).not.toContain(MARK);

    frame = await step(setup, () => app.actions.showTicketsView("backlog"));
    expect(lineWith(frame, "Updated backlog title")).toContain(MARK);
    expect(lineWith(frame, "Untouched backlog")).not.toContain(MARK);
  });

  test("in a ticket's detail opened after it: the new comment, not an older one", async () => {
    const project = await mountProject(fiveTickets);
    const { app, handle, setup } = project;
    await addTicketComment(handle, 3, "Older note", "Ada");
    await project.refresh();
    await addTicketComment(handle, 3, "Agent note", "Bot");
    await project.refresh();
    await step(setup, () => app.actions.pushTicket(3));
    const frame = await until(setup, () => setup.captureCharFrame().includes("Agent note"));
    expect(lineWith(frame, "Bot")).toContain(MARK);
    expect(lineWith(frame, "Ada")).not.toContain(MARK);
  });

  test("in an open ticket detail: only the comment that came with this refresh", async () => {
    const project = await mountProject(fiveTickets);
    const { app, handle, setup } = project;
    await addTicketComment(handle, 3, "Agent note", "Bot");
    await project.refresh();
    await step(setup, () => app.actions.pushTicket(3));
    await until(setup, () => setup.captureCharFrame().includes("Agent note"));
    await addTicketComment(handle, 3, "Second agent note", "Bot2");
    await project.refresh();
    const frame = await until(setup, () => setup.captureCharFrame().includes("Second agent note"));
    expect(lineWith(frame, "Bot2")).toContain(MARK);
    expect(lineWith(frame, "Bot ")).not.toContain(MARK);
  });

  test("in the Docs tree: a page whose body changed, not one changed before the last refresh", async () => {
    const project = await mountProject(twoPages, "docs");
    const { handle, setup } = project;
    await until(setup, () => setup.captureCharFrame().includes("Edited doc"));
    await createPage(handle, { name: "New doc", folder: "", body: "Fresh page" });
    await project.refresh();
    await writePageBody(handle, "Edited doc", "Alpha beta gamma delta.");
    const frame = await project.refresh();
    expect(lineWith(frame, "≡ Edited doc")).toContain(MARK);
    expect(lineWith(frame, "≡ Untouched doc")).not.toContain(MARK);
    expect(lineWith(frame, "≡ New doc")).not.toContain(MARK);
  });

  test("in the thread pane: only the reply that came with this refresh", async () => {
    const project = await mountProject(twoPages, "docs");
    const { app, handle, setup } = project;
    await until(setup, () => setup.captureCharFrame().includes("Edited doc"));
    await replyToPageThread(handle, 1, "Agent reply", "Bot");
    await project.refresh();
    await replyToPageThread(handle, 1, "Newest thread reply", "Reviewer");
    await project.refresh();
    const edited = app.getState().project?.pages.find((page) => page.name === "Edited doc");
    if (edited === undefined) throw new Error("missing Edited doc");
    await step(setup, () => app.actions.selectDoc({ kind: "page", id: edited.id }));
    await until(setup, () => setup.captureCharFrame().includes(BODY));
    await step(setup, () => setup.mockInput.pressTab());
    const frame = await step(setup, () => setup.mockInput.pressKey("]"));
    expect(frame).toContain("Newest thread reply");
    expect(lineWith(frame, "Reviewer")).toContain(MARK);
    expect(lineWith(frame, "Ada")).not.toContain(MARK);
    expect(lineWith(frame, "Bot")).not.toContain(MARK);
  });

  test("in the Inbox: a comment flagged elsewhere, not one it held, though the Inbox was never shown", async () => {
    const project = await mountProject(twoPages);
    const { app, handle, setup } = project;
    await replyToPageThread(handle, 1, "Newest thread reply", "Reviewer", true);
    await project.refresh();
    await step(setup, () => app.actions.showPage("inbox"));
    const frame = await until(setup, () =>
      setup.captureCharFrame().includes("Newest thread reply"),
    );
    expect(lineWith(frame, "Newest thread reply")).toContain(MARK);
    expect(lineWith(frame, "Quiet thread")).not.toContain(MARK);
  });

  test("with the Nerd Font mark when icons is set to nerd-font", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Nerd ticket", status: "To do" });
    });
    setUserSetting(loaded.fixture.env, "icons", "nerd-font");
    expect(await loaded.app.actions.refresh()).toBe(true);
    loaded.app.actions.showPage("tickets");
    const { setup } = await mountApp(mount, {
      app: loaded.app,
      followLook: true,
      renderer: { width: 100, height: 24 },
    });
    await step(setup);
    await updateTicket(loaded.handle, 1, { title: "Nerd updated" });
    const frame = await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(lineWith(frame, "#1 Nerd updated")).toContain(ICONS["nerd-font"].changed);
    expect(lineWith(frame, "#1 Nerd updated")).not.toContain(MARK);
  });
});

describe("no mark", () => {
  test("after a second ctrl+r with nothing new, for any kind of change", async () => {
    const project = await mountProject(async (handle) => {
      await fiveTickets(handle);
      await twoPages(handle);
    });
    const { app, handle, setup } = project;
    await updateTicket(handle, 2, { title: "Updated active" });
    await addTicketComment(handle, 3, "Agent note", "Bot");
    await writePageBody(handle, "Edited doc", "Alpha beta gamma delta.");
    await replyToPageThread(handle, 1, "Newest thread reply", "Reviewer", true);
    await createPageThread(
      handle,
      "Untouched doc",
      [anchorFor("Stay the same.", "Stay")],
      "New thread",
      "Bot",
    );
    const marked = await project.refresh();
    expect(lineWith(marked, "#2 Updated active")).toContain(MARK);
    const changes = () => app.getState().refreshChanges;
    expect(changes().pages.size).toBeGreaterThan(0);
    expect(changes().threads.size).toBeGreaterThan(0);
    expect(changes().threadComments.size).toBeGreaterThan(0);
    expect(changes().inboxItems.size).toBe(1);
    await step(setup, () => app.actions.pushTicket(3));
    const detail = await until(setup, () => setup.captureCharFrame().includes("Agent note"));
    expect(lineWith(detail, "Bot")).toContain(MARK);
    expect(changes().ticketComments.size).toBeGreaterThan(0);

    expect(await project.refresh()).not.toContain(MARK);
    expect(changes().tickets.size).toBe(0);
    expect(changes().pages.size).toBe(0);
    expect(changes().threads.size).toBe(0);
    expect(changes().threadComments.size).toBe(0);
    expect(changes().ticketComments.size).toBe(0);
    expect(changes().inboxItems.size).toBe(0);
    await step(setup, () => app.actions.showPage("inbox"));
    const inbox = await until(setup, () =>
      setup.captureCharFrame().includes("Newest thread reply"),
    );
    expect(inbox).not.toContain(MARK);
  });

  test("for the app's own writes, after ctrl+r", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Base ticket", status: "To do" });
      const doc = await createPage(handle, { name: "Spec", folder: "", body: "Anchor sentence." });
      await createPageThread(
        handle,
        doc.id,
        [anchorFor("Anchor sentence.", "Anchor")],
        "Initial thread",
        "Ada",
      );
    });
    const { app } = loaded;
    app.actions.showPage("tickets");
    const { setup } = await mountApp(mount, { app, renderer: { width: 120, height: 28 } });
    await step(setup);

    await step(setup, async () => {
      const created = await app.actions.createTicket({ title: "TUI created", status: "To do" });
      if (created === undefined) throw new Error("ticket was not created");
      const updated = await app.actions.updateTicket(1, { title: "TUI updated" });
      if (updated === undefined) throw new Error("ticket was not updated");
      const comment = await app.actions.addTicketComment(1, "TUI ticket comment");
      if (comment === undefined) throw new Error("ticket comment was not added");
      const pageRes = await app.actions.createPage("TUI page", null);
      if (!("created" in pageRes)) throw new Error("page was not created");
      const saved = await app.actions.savePageBody(
        pageRes.created.id,
        "TUI body",
        pageRes.created.etag,
      );
      if (saved === undefined || !("saved" in saved)) throw new Error("page body was not saved");
      const spec = app.getState().project?.pages.find((p) => p.name === "Spec");
      if (spec === undefined) throw new Error("missing Spec page");
      const createdThread = await app.actions.createPageThread(
        spec.id,
        [anchorFor("Anchor sentence.", "sentence")],
        "TUI thread",
      );
      if (createdThread === undefined) throw new Error("thread was not created");
      const replied = await app.actions.replyToPageThread(createdThread.id, "TUI reply");
      if (replied === undefined) throw new Error("reply was not added");
    });

    const frame = await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    const changes = app.getState().refreshChanges;
    expect(changes.tickets.size).toBe(0);
    expect(changes.pages.size).toBe(0);
    expect(changes.threads.size).toBe(0);
    expect(changes.threadComments.size).toBe(0);
    expect(changes.ticketComments.size).toBe(0);
    lineWith(frame, "#1 TUI updated");
    lineWith(frame, "#2 TUI created");
    expect(frame).not.toContain(MARK);
  });

  test("for a thread and an inbox item a docs write read again", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      const doc = await createPage(handle, { name: "Guide", folder: "", body: "Hello world." });
      await createPageThread(handle, doc.id, [anchorFor("Hello world.", "Hello")], "First", "Ada");
    });
    const { app, handle } = loaded;
    const { setup } = await mountApp(mount, { app, renderer: { width: 120, height: 28 } });
    await step(setup, () => app.actions.showPage("inbox"));
    const guide = app.getState().project?.pages.find((each) => each.name === "Guide");
    if (guide === undefined) throw new Error("missing Guide");
    await replyToPageThread(handle, 1, "Seen through the write", "Bob", true);
    await step(setup, () => app.actions.savePageBody(guide.id, "Hello world, again.", guide.etag));
    await until(setup, () => setup.captureCharFrame().includes("Seen through the write"));

    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(app.getState().refreshChanges.threads.size).toBe(0);
    expect(app.getState().refreshChanges.threadComments.size).toBe(0);
    expect(app.getState().refreshChanges.inboxItems.size).toBe(0);
  });
});
