import { afterEach, describe, expect, test } from "bun:test";
import { ICONS } from "../../src/core/icons.ts";
import { matchQuote } from "../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../src/core/markdown/segments.ts";
import { createPageThread, replyToPageThread } from "../../src/service/comments.ts";
import { createPage } from "../../src/service/pages.ts";
import { createTicket } from "../../src/service/tickets.ts";
import { setUserSetting } from "../../src/service/user-settings.ts";
import { mountApp } from "./commands/harness.tsx";
import { mountPerTest, step } from "./render.ts";
import { closeHandles, loadedApp } from "./state/helpers.ts";
import { cliJson, runElsewhere, until } from "./tickets/helpers.tsx";
import { cellColours, columnOf, lines, lineWith, rowOf, strayColours } from "./widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

function anchorFor(body: string, quote: string) {
  const match = matchQuote(segmentsOf(parsePage(body)), quote);
  if (match.kind !== "matched") throw new Error(`quote not found: ${quote}`);
  return match.occurrence.anchor;
}

describe("refresh change marks", () => {
  test("CLI writes then ctrl+r mark exactly what changed across Board, Table, Backlog, Ticket detail, Docs tree, Thread pane and Inbox, and a second ctrl+r clears every mark", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Untouched active", status: "To do" });
      await createTicket(handle, { title: "Will update", status: "To do" });
      await createTicket(handle, { title: "Will get comment", status: "To do" });
      await createTicket(handle, { title: "Untouched backlog", status: "Backlog" });
      await createTicket(handle, { title: "Updated backlog", status: "Backlog" });
      await createPage(handle, { name: "Untouched doc", folder: "", body: "Stay the same." });
      const doc = await createPage(handle, {
        name: "Edited doc",
        folder: "",
        body: "Alpha beta gamma.",
      });
      await createPageThread(
        handle,
        doc.id,
        [anchorFor("Alpha beta gamma.", "Alpha")],
        "Opening note",
        "Ada",
      );
      await createPageThread(
        handle,
        doc.id,
        [anchorFor("Alpha beta gamma.", "gamma")],
        "Quiet thread",
        "Ada",
      );
    });

    const { app } = loaded;
    app.actions.showPage("tickets");
    const { setup } = await mountApp(mount, { app, renderer: { width: 120, height: 32 } });
    await step(setup);
    const refresh = () => step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    const mark = ICONS.unicode.changed;
    const warning = app.getState().theme.colours.warning;

    // External CLI writes: update ticket #2, comment on ticket #3, create ticket #6, update backlog #5,
    // update page "Edited doc", create page "New doc", reply to thread #1, create thread on "Untouched doc".
    await runElsewhere(loaded, ["ticket", "update", "2", "--title", "Updated active"]);
    await runElsewhere(loaded, [
      "ticket",
      "comment",
      "add",
      "3",
      "--body",
      "Agent note",
      "--author",
      "Bot",
    ]);
    await runElsewhere(loaded, ["ticket", "create", "--title", "Brand new", "--status", "To do"]);
    await runElsewhere(loaded, ["ticket", "update", "5", "--title", "Updated backlog title"]);
    await runElsewhere(loaded, [
      "page",
      "update",
      "Edited doc",
      "--body",
      "Alpha beta gamma delta.",
    ]);
    await runElsewhere(loaded, ["page", "create", "New doc", "--body", "Fresh page"]);
    await runElsewhere(loaded, [
      "comment",
      "reply",
      "1",
      "--body",
      "Agent reply",
      "--author",
      "Bot",
    ]);
    await cliJson(loaded, [
      "comment",
      "create",
      "Untouched doc",
      "--quote",
      "Stay",
      "--body",
      "New thread body",
      "--author",
      "Bot",
    ]);

    // Manual refresh via ctrl+r (no notice line added).
    let frame = await refresh();
    expect(app.getState().notice).toBeNull();
    expect(strayColours(setup.captureSpans(), app.getState().theme)).toEqual([]);

    // 1. Board cards: #2, #3, #6 marked; #1 unmarked.
    expect(lineWith(frame, "#2 Updated active")).toContain(mark);
    expect(lineWith(frame, "#3 Will get comment")).toContain(mark);
    expect(lineWith(frame, "#6 Brand new")).toContain(mark);
    expect(lineWith(frame, "#1 Untouched active")).not.toContain(mark);
    const boardRow = rowOf(frame, "#2 Updated active");
    const boardCol = columnOf(lines(frame)[boardRow] ?? "", mark);
    expect(cellColours(setup.captureSpans(), boardRow)[boardCol]?.fg).toBe(warning);

    // 2. Table view: #2, #3, #5, #6 marked; #1, #4 unmarked.
    await step(setup, () => app.actions.showTicketsView("table"));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, "Updated active")).toContain(mark);
    expect(lineWith(frame, "Will get comment")).toContain(mark);
    expect(lineWith(frame, "Updated backlog title")).toContain(mark);
    expect(lineWith(frame, "Brand new")).toContain(mark);
    expect(lineWith(frame, "Untouched active")).not.toContain(mark);
    expect(lineWith(frame, "Untouched backlog")).not.toContain(mark);

    // 3. Backlog view: #5 marked; #4 unmarked.
    await step(setup, () => app.actions.showTicketsView("backlog"));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, "Updated backlog title")).toContain(mark);
    expect(lineWith(frame, "Untouched backlog")).not.toContain(mark);

    // 4. Ticket detail: opening ticket #3 after refresh resolves and marks the new comment!
    await step(setup, () => app.actions.pushTicket(3));
    frame = await until(setup, () => setup.captureCharFrame().includes("Agent note"));
    expect(lineWith(frame, "Bot")).toContain(mark);

    // Also while detail is already open, another CLI comment + ctrl+r marks only the newest comment.
    await runElsewhere(loaded, [
      "ticket",
      "comment",
      "add",
      "3",
      "--body",
      "Second agent note",
      "--author",
      "Bot2",
    ]);
    frame = await refresh();
    await until(setup, () => setup.captureCharFrame().includes("Second agent note"));
    frame = setup.captureCharFrame();
    expect(lineWith(frame, "Bot2")).toContain(mark);
    expect(lineWith(frame, "Bot ")).not.toContain(mark);

    // Re-trigger CLI edits on docs/threads before checking Docs & Inbox (since the refresh above
    // replaced the previous marks).
    await runElsewhere(loaded, [
      "page",
      "update",
      "Edited doc",
      "--body",
      "Alpha beta gamma epsilon.",
    ]);
    await runElsewhere(loaded, [
      "comment",
      "reply",
      "1",
      "--body",
      "Newest thread reply",
      "--author",
      "Reviewer",
    ]);
    await step(setup, () => app.actions.showPage("docs"));
    await until(setup, () => setup.captureCharFrame().includes("Edited doc"));
    frame = await refresh();

    // 5. Docs tree: "Edited doc" marked; "Untouched doc" and "New doc" unmarked.
    expect(lineWith(frame, "≡ Edited doc")).toContain(mark);
    // The tree cuts the name to fit beside its thread count.
    expect(lineWith(frame, "≡ Untouched d")).not.toContain(mark);
    expect(lineWith(frame, "≡ New doc")).not.toContain(mark);

    // 6. Thread pane: select "Edited doc", open thread #1 -> only "Reviewer" reply marked; "Ada" and "Bot" unmarked.
    const editedPage = app.getState().project?.pages.find((p) => p.name === "Edited doc");
    if (editedPage === undefined) throw new Error("missing Edited doc");
    await step(setup, () => app.actions.selectDoc({ kind: "page", id: editedPage.id }));
    await until(setup, () => setup.captureCharFrame().includes("Alpha beta gamma epsilon."));
    await step(setup, () => setup.mockInput.pressTab());
    frame = await step(setup, () => setup.mockInput.pressKey("]"));
    expect(frame).toContain("Newest thread reply");
    expect(lineWith(frame, "Reviewer")).toContain(mark);
    expect(lineWith(frame, "Ada")).not.toContain(mark);
    expect(lineWith(frame, "Bot")).not.toContain(mark);

    // 7. Inbox: thread #1 (with new reply) marked; quiet thread #2 unmarked.
    await step(setup, () => app.actions.showPage("inbox"));
    frame = await until(setup, () => setup.captureCharFrame().includes("Newest thread reply"));
    expect(lineWith(frame, "Newest thread reply")).toContain(mark);
    expect(lineWith(frame, "Quiet thread")).not.toContain(mark);

    // 8. Second refresh with no changes clears EVERY mark.
    frame = await refresh();
    expect(lineWith(frame, "Newest thread reply")).not.toContain(mark);
    expect(app.getState().refreshChanges.tickets.size).toBe(0);
    expect(app.getState().refreshChanges.pages.size).toBe(0);
    expect(app.getState().refreshChanges.threads.size).toBe(0);
    expect(app.getState().refreshChanges.threadComments.size).toBe(0);
    expect(app.getState().refreshChanges.ticketComments.size).toBe(0);
  });

  test("TUI writes followed by a manual refresh mark nothing", async () => {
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
    const { setup } = await mountApp(mount, { app, renderer: { width: 120, height: 28 } });
    await step(setup);

    // Perform TUI writes across tickets, ticket comments, pages, and page threads.
    await step(setup, async () => {
      await app.actions.createTicket({ title: "TUI created", status: "To do" });
      await app.actions.updateTicket(1, { title: "TUI updated" });
      await app.actions.addTicketComment(1, "TUI ticket comment");
      const pageRes = await app.actions.createPage("TUI page", null);
      if ("created" in pageRes) {
        await app.actions.savePageBody(pageRes.created.id, "TUI body", pageRes.created.etag);
      }
      const spec = app.getState().project?.pages.find((p) => p.name === "Spec");
      if (spec !== undefined) {
        const createdThread = await app.actions.createPageThread(
          spec.id,
          [anchorFor("Anchor sentence.", "sentence")],
          "TUI thread",
        );
        if (createdThread !== undefined) {
          await app.actions.replyToPageThread(createdThread.id, "TUI reply");
        }
      }
    });

    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    const changes = app.getState().refreshChanges;
    expect(changes.tickets.size).toBe(0);
    expect(changes.pages.size).toBe(0);
    expect(changes.threads.size).toBe(0);
    expect(changes.threadComments.size).toBe(0);
    expect(changes.ticketComments.size).toBe(0);
    expect(setup.captureCharFrame()).not.toContain(ICONS.unicode.changed);
  });

  test("draws the Nerd Font changed mark when icons is set to nerd-font", async () => {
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

    await runElsewhere(loaded, ["ticket", "update", "1", "--title", "Nerd updated"]);
    const frame = await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(lineWith(frame, "#1 Nerd updated")).toContain(ICONS["nerd-font"].changed);
    expect(lineWith(frame, "#1 Nerd updated")).not.toContain(ICONS.unicode.changed);
  });

  test("replyToPageThread externally via service while on Docs marks thread in Inbox without visiting Inbox first", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      const doc = await createPage(handle, { name: "Guide", folder: "", body: "Hello world." });
      await createPageThread(handle, doc.id, [anchorFor("Hello world.", "Hello")], "First", "Ada");
    });
    const { app } = loaded;
    const { setup } = await mountApp(mount, { app, renderer: { width: 120, height: 28 } });
    await step(setup);
    // Start on Tickets, never visited Docs or Inbox.
    const handle = app.getState().project?.handle;
    if (handle === undefined) throw new Error("missing handle");
    await replyToPageThread(handle, 1, "External reply", "Bob");

    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(app.getState().refreshChanges.threads.has(1)).toBe(true);
    await step(setup, () => app.actions.showPage("inbox"));
    const frame = await until(setup, () => setup.captureCharFrame().includes("External reply"));
    expect(lineWith(frame, "External reply")).toContain(ICONS.unicode.changed);
  });

  test("threads a docs write read again while the Inbox is on show are known, so not marked", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      const doc = await createPage(handle, { name: "Guide", folder: "", body: "Hello world." });
      await createPageThread(handle, doc.id, [anchorFor("Hello world.", "Hello")], "First", "Ada");
    });
    const { app } = loaded;
    const { setup } = await mountApp(mount, { app, renderer: { width: 120, height: 28 } });
    await step(setup, () => app.actions.showPage("inbox"));
    await until(setup, () => setup.captureCharFrame().includes("First"));
    const handle = app.getState().project?.handle;
    const guide = app.getState().project?.pages.find((each) => each.name === "Guide");
    if (handle === undefined || guide === undefined) throw new Error("missing project");
    await replyToPageThread(handle, 1, "Seen through the write", "Bob");
    await step(setup, () => app.actions.savePageBody(guide.id, "Hello world, again.", guide.etag));
    await until(setup, () => setup.captureCharFrame().includes("Seen through the write"));

    await step(setup, () => setup.mockInput.pressKey("r", { ctrl: true }));
    expect(app.getState().refreshChanges.threads.size).toBe(0);
    expect(app.getState().refreshChanges.threadComments.size).toBe(0);
  });
});
