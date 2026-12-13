import { afterEach, describe, expect, test } from "bun:test";
import { addTicketComment, createPageThread } from "../../../src/service/comments.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { footerOf } from "../commands/harness.tsx";
import { docsProject, mountDocs, pageNamed } from "../docs/helpers.tsx";
import { cursorLine, until } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { anchorFor, closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

async function cli(loaded: LoadedApp, args: readonly string[]) {
  const result = await runCli([...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
  });
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout) as unknown;
}

function readOf(loaded: LoadedApp, id: number): string | null | undefined {
  return loaded.app.getState().project?.inboxItems.find((item) => item.id === id)?.read;
}

function headerOf(frame: string): string {
  return lines(frame)[0] ?? "";
}

/**
 * Alpha with a thread Claude flagged (item 1) and one Ada did not flag; ticket 1 with a comment
 * Claude flagged (item 2) and a plain one. Item 2 is the newer.
 */
async function flagged() {
  const body = "Alpha first line.\n\nAlpha second line.";
  const loaded = await docsProject({ pages: [{ name: "Alpha", body }] });
  const { handle } = loaded;
  const alpha = pageNamed(loaded.app, "Alpha").id;
  const asked = await createPageThread(
    handle,
    alpha,
    [anchorFor(body, "first")],
    "Which file?\nMore detail",
    "Claude",
    true,
  );
  await createPageThread(handle, alpha, [anchorFor(body, "second")], "Not flagged", "Ada");
  const ticket = await createTicket(handle, { title: "Parse flags" });
  await Bun.sleep(2);
  await addTicketComment(handle, ticket.id, "Blocked on the parser", "Claude", true);
  await addTicketComment(handle, ticket.id, "Plain note", null);
  await loaded.app.actions.refresh();
  return { loaded, alpha, asked, ticket };
}

async function mountInbox(loaded: LoadedApp, size = { width: 120, height: 24 }) {
  const mounted = await mountDocs(mount, loaded, size);
  await step(mounted.setup, () => loaded.app.actions.showPage("inbox"));
  await loaded.app.actions.settled();
  return { ...mounted, frame: await step(mounted.setup) };
}

describe("the Inbox page", () => {
  test("the Inbox tab counts the unread items before the Inbox is shown", async () => {
    const { loaded } = await flagged();
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    expect(headerOf(setup.captureCharFrame())).toContain("Inbox 2");
  });

  test("opens on the unread items, newest first: who, the comment's first line, what it is about and when", async () => {
    const { loaded } = await flagged();
    const { frame } = await mountInbox(loaded);
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(loaded.app.getState().inboxPage.filter).toBe("unread");
    const titles = lineWith(frame, "Message");
    for (const title of ["From", "About", "When"]) expect(titles).toContain(title);
    expect(titles).not.toContain("Status");
    expect(rowOf(frame, "Blocked on the parser")).toBeLessThan(rowOf(frame, "Which file?"));
    const page = lineWith(frame, "Which file?");
    expect(page).toContain("Claude");
    expect(page).toContain("Alpha");
    expect(page).not.toContain("More detail");
    expect(lineWith(frame, "Blocked on the parser")).toContain("#1");
    for (const quiet of ["Not flagged", "Plain note"]) expect(frame).not.toContain(quiet);
    expect(lineWith(frame, "Filter")).toContain("2 items");
  });

  test("enter on a page's item opens the page on its thread, which reads it", async () => {
    const { loaded, asked } = await flagged();
    const { setup, arrow, enter, pressEscape } = await mountInbox(loaded);
    await arrow("down");
    expect(cursorLine(setup.captureCharFrame())).toContain("Which file?");
    await enter();
    expect(screenKinds(loaded)).toEqual(["inbox", "doc"]);
    expect(loaded.app.getState().screens.at(-1)?.threadId).toBe(asked.id);
    await until(setup, () => readOf(loaded, 1) !== null);
    expect(readOf(loaded, 2)).toBeNull();
    // The first escape leaves the thread's panel, the second the page.
    await pressEscape();
    await pressEscape();
    const back = await step(setup);
    expect(screenKinds(loaded)).toEqual(["inbox"]);
    expect(headerOf(back)).toContain("Inbox 1");
    expect(back).not.toContain("Which file?");
  });

  test("enter on a ticket's item opens the ticket, which reads it", async () => {
    const { loaded, ticket } = await flagged();
    const { setup, enter, pressEscape } = await mountInbox(loaded);
    expect(cursorLine(setup.captureCharFrame())).toContain("Blocked on the parser");
    await enter();
    expect(screenKinds(loaded)).toEqual(["inbox", "ticket"]);
    expect(loaded.app.getState().screens.at(-1)?.ticketId).toBe(ticket.id);
    await until(setup, () => readOf(loaded, 2) !== null);
    expect(readOf(loaded, 1)).toBeNull();
    await pressEscape();
    const back = await step(setup);
    expect(back).not.toContain("Blocked on the parser");
    expect(cursorLine(back)).toContain("Which file?");
  });

  test("a ticket or a thread shown anywhere reads its items; the Inbox need not be open", async () => {
    const { loaded, alpha, asked, ticket } = await flagged();
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await step(setup, () => loaded.app.actions.pushTicket(ticket.id));
    await until(setup, () => readOf(loaded, 2) !== null);
    expect(headerOf(await step(setup))).toContain("Inbox 1");
    await step(setup, () => loaded.app.actions.pushDoc(alpha, { threadId: asked.id }));
    await until(setup, () => readOf(loaded, 1) !== null);
    const frame = await step(setup);
    expect(headerOf(frame)).not.toMatch(/Inbox \d/);
  });

  test("enter opens a thread flagged since the page's threads were read, on the page the Docs tree holds", async () => {
    const { loaded, alpha } = await flagged();
    const { setup, enter } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await until(setup, () => loaded.app.getState().project?.pageThreads.has(alpha) === true);
    const created = (await cli(loaded, [
      "page-comment",
      "create",
      "Alpha",
      "--quote",
      "Alpha second line.",
      "--body",
      "Fresh question",
      "--inbox",
    ])) as { id: number };
    await step(setup, () => loaded.app.actions.showPage("inbox"));
    await loaded.app.actions.settled();
    expect(cursorLine(await step(setup))).toContain("Fresh question");
    await enter();
    await until(setup, () => readOf(loaded, 3) !== null);
    expect(loaded.app.getState().screens.at(-1)?.threadId).toBe(created.id);
    expect(setup.captureCharFrame()).toContain("Fresh question");
  });

  test("a ticket covered by another screen reads nothing until it is on top again", async () => {
    const { loaded, alpha, ticket } = await flagged();
    const { setup, pressEscape } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await step(setup, () => loaded.app.actions.pushTicket(ticket.id));
    await until(setup, () => readOf(loaded, 2) !== null);
    await step(setup, () => loaded.app.actions.pushDoc(alpha));
    await cli(loaded, ["ticket", "comment", "add", "1", "--body", "While away", "--inbox"]);
    await loaded.app.actions.refresh();
    await loaded.app.actions.settled();
    await step(setup);
    expect(readOf(loaded, 3)).toBeNull();
    await pressEscape();
    await until(setup, () => readOf(loaded, 3) !== null);
  });

  test("a page shown with no thread open reads nothing", async () => {
    const { loaded, alpha } = await flagged();
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await step(setup, () => loaded.app.actions.pushDoc(alpha));
    await until(setup, () => setup.captureCharFrame().includes("Alpha first line."));
    await loaded.app.actions.settled();
    expect(readOf(loaded, 1)).toBeNull();
  });

  test("r marks the item read and u unread again; ] and [ step Unread, Read and All, wrapping", async () => {
    const { loaded } = await flagged();
    const { setup, press } = await mountInbox(loaded);
    const filter = () => loaded.app.getState().inboxPage.filter;
    await press("r");
    await until(setup, () => readOf(loaded, 2) !== null);
    let frame = await step(setup);
    expect(frame).not.toContain("Blocked on the parser");
    expect(headerOf(frame)).toContain("Inbox 1");

    frame = await press("]");
    expect(filter()).toBe("read");
    expect(lineWith(frame, "Message")).not.toContain("Status");
    expect(cursorLine(frame)).toContain("Blocked on the parser");
    expect(frame).not.toContain("Which file?");

    frame = await press("]");
    expect(filter()).toBe("all");
    expect(lineWith(frame, "Message")).toContain("Status");
    expect(lineWith(frame, "Blocked on the parser")).toMatch(/ Read /);
    expect(lineWith(frame, "Which file?")).toContain("Unread");

    await press("]");
    expect(filter()).toBe("unread");
    await press("[");
    expect(filter()).toBe("all");
    await press("[");
    expect(filter()).toBe("read");
    await press("u");
    await until(setup, () => readOf(loaded, 2) === null);
    expect(await step(setup)).toContain("No read items");
  });

  test("the footer offers Read on an unread item and Unread on a read one", async () => {
    const { loaded } = await flagged();
    const { setup, press } = await mountInbox(loaded, { width: 160, height: 24 });
    let footer = footerOf(setup.captureCharFrame());
    expect(footer).toContain("r Read");
    expect(footer).not.toContain("u Unread");
    await press("r");
    await until(setup, () => readOf(loaded, 2) !== null);
    await press("]");
    footer = footerOf(await step(setup));
    expect(footer).toContain("u Unread");
    expect(footer).not.toContain("r Read");
  });

  test("a click on a filter's tab in the header shows it", async () => {
    const { loaded } = await flagged();
    const { setup } = await mountInbox(loaded);
    const filter = () => loaded.app.getState().inboxPage.filter;
    for (const [tab, shown] of [
      ["Read", "read"],
      ["All", "all"],
      ["Unread", "unread"],
    ] as const) {
      const header = headerOf(setup.captureCharFrame());
      const at = columnOf(header, tab, columnOf(header, "Inbox") + "Inbox 2".length);
      await step(setup, () => setup.mockMouse.click(at, 0));
      expect(filter()).toBe(shown);
    }
  });

  test("/ filters the rows by who wrote them, the comment and what they are about, with a count", async () => {
    const { loaded } = await flagged();
    const { setup, press, pressEscape } = await mountInbox(loaded);
    const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
    await press("/");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    const parser = await type("parser");
    expect(lineWith(parser, "Filter")).toContain("1 of 2 items");
    expect(parser).not.toContain("Which file?");
    for (let n = 0; n < "parser".length; n++) await press("BACKSPACE");
    const alpha = await type("alpha");
    expect(alpha).toContain("Which file?");
    expect(alpha).not.toContain("Blocked on the parser");
    for (let n = 0; n < "alpha".length; n++) await press("BACKSPACE");
    expect(lineWith(await type("claude"), "Filter")).toContain("2 items");
    expect(await type("x")).toContain("No item matches the filter");
    await pressEscape();
    await pressEscape();
    expect(loaded.app.getState().inboxPage.query).toBe("");
  });

  test("o steps the sort through the columns shown and back to the newest first; O turns it round", async () => {
    const { loaded } = await flagged();
    const { press } = await mountInbox(loaded);
    const sort = () => loaded.app.getState().inboxPage.sort;
    const byFrom = await press("o");
    expect(sort()).toEqual({ column: "from", direction: "ascending" });
    expect(lineWith(byFrom, "Message")).toMatch(/From +↑/);
    for (const column of ["message", "about", "when"] as const) {
      await press("o");
      expect(sort()?.column).toBe(column);
    }
    const reversed = await press("O");
    expect(sort()).toEqual({ column: "when", direction: "ascending" });
    expect(rowOf(reversed, "Which file?")).toBeLessThan(rowOf(reversed, "Blocked on the parser"));
    await press("o");
    expect(sort()).toBeNull();
  });

  test("an empty inbox says so for each filter, and its tab shows no count", async () => {
    const loaded = await docsProject({ pages: [{ name: "Quiet", body: "Nothing here." }] });
    const { frame, press } = await mountInbox(loaded);
    expect(frame).toContain("No unread items");
    expect(headerOf(frame)).not.toMatch(/Inbox \d/);
    expect(await press("]")).toContain("No read items");
    expect(await press("]")).toContain("No items");
  });

  test("comments written in the TUI never reach the Inbox", async () => {
    const { loaded, alpha, ticket } = await flagged();
    await loaded.app.actions.addTicketComment(ticket.id, "From the TUI");
    const body = "Alpha first line.\n\nAlpha second line.";
    await loaded.app.actions.createPageThread(alpha, [anchorFor(body, "Alpha second")], "Also TUI");
    expect(loaded.app.getState().project?.inboxItems.map((item) => item.id)).toEqual([2, 1]);
    expect(await cli(loaded, ["inbox", "list", "--status", "all"])).toHaveLength(2);
  });

  test("ctrl+r picks up a comment an agent flagged outside, marked as changed", async () => {
    const { loaded } = await flagged();
    const { refresh } = await mountInbox(loaded);
    await cli(loaded, [
      "ticket",
      "comment",
      "add",
      "1",
      "--body",
      "Ready for a look",
      "--author",
      "Claude",
      "--inbox",
    ]);
    const frame = await refresh();
    expect(rowOf(frame, "Ready for a look")).toBeLessThan(rowOf(frame, "Blocked on the parser"));
    expect(headerOf(frame)).toContain("Inbox 3");
    expect([...loaded.app.getState().refreshChanges.inboxItems]).toEqual([3]);
  });

  test("enter on an item about a ticket made since the state was read reads the project first", async () => {
    const { loaded } = await flagged();
    const { setup, enter } = await mountInbox(loaded);
    await cli(loaded, ["ticket", "create", "--title", "Made by an agent"]);
    await cli(loaded, ["ticket", "comment", "add", "2", "--body", "Look at #2", "--inbox"]);
    await step(setup, () => loaded.app.actions.showPage("inbox"));
    await loaded.app.actions.settled();
    expect(cursorLine(await step(setup))).toContain("Look at #2");
    await enter();
    await until(setup, () => screenKinds(loaded).includes("ticket"));
    expect(loaded.app.getState().screens.at(-1)?.ticketId).toBe(2);
    await until(setup, () => setup.captureCharFrame().includes("Made by an agent"));
  });

  test("showing the Inbox reads the items again", async () => {
    const { loaded } = await flagged();
    const { setup } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await cli(loaded, ["page-comment", "reply", "1", "--body", "Any news?", "--inbox"]);
    await step(setup, () => loaded.app.actions.showPage("inbox"));
    await loaded.app.actions.settled();
    expect(await step(setup)).toContain("Any news?");
  });

  test("deleting a flagged thread, ticket comment or ticket takes its items away", async () => {
    const { loaded, asked, ticket } = await flagged();
    const { setup } = await mountInbox(loaded);
    await loaded.app.actions.deletePageThread(asked.id);
    expect(await step(setup)).not.toContain("Which file?");
    await loaded.app.actions.deleteTicketComment(ticket.id, 1);
    expect(await step(setup)).toContain("No unread items");
    await addTicketComment(loaded.handle, ticket.id, "Flagged again", "Claude", true);
    await loaded.app.actions.refresh();
    expect(await step(setup)).toContain("Flagged again");
    await loaded.app.actions.deleteTicket(ticket.id);
    const frame = await step(setup);
    expect(frame).toContain("No unread items");
    expect(headerOf(frame)).not.toMatch(/Inbox \d/);
  });

  test("an archived page's items leave the Inbox and come back with it", async () => {
    const { loaded, alpha } = await flagged();
    const { setup } = await mountInbox(loaded);
    await loaded.app.actions.setDocArchived({ kind: "page", id: alpha }, true);
    expect(await step(setup)).not.toContain("Which file?");
    expect(headerOf(setup.captureCharFrame())).toContain("Inbox 1");
    await loaded.app.actions.setDocArchived({ kind: "page", id: alpha }, false);
    expect(await step(setup)).toContain("Which file?");
  });
});
