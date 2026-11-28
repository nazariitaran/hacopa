import { afterEach, describe, expect, test } from "bun:test";
import { matchQuote } from "../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { addTicketComment, createPageThread } from "../../../src/service/comments.ts";
import { createPage, getPage } from "../../../src/service/pages.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { closeHandles, loadedApp } from "./helpers.ts";

afterEach(closeHandles);

async function until(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 400 && !check(); tries++) await Bun.sleep(5);
  expect(check()).toBe(true);
}

function anchorFor(body: string, quote: string) {
  const match = matchQuote(segmentsOf(parsePage(body)), quote);
  if (match.kind !== "matched") throw new Error(`quote not found: ${quote}`);
  return match.occurrence.anchor;
}

/**
 * A project of three tickets and three pages, each page with one open thread. The Docs page's
 * selection, whose body is kept while it is selected, is the first page; the tests show the others.
 */
async function withPages() {
  const ids: number[] = [];
  const loaded = await loadedApp(3, async (handle) => {
    for (const name of ["Alpha", "Beta", "Gamma"]) {
      const body = `# ${name}\n\nSome text.`;
      const page = await createPage(handle, { name, body });
      ids.push(page.id);
      await createPageThread(handle, page.id, [anchorFor(body, "Some text.")], "A thread");
    }
    await addTicketComment(handle, 1, "On the first ticket");
  });
  loaded.app.actions.showPage("tickets");
  const [selected = -1, one = -1, two = -1] = ids;
  expect(loaded.app.getState().docsPage.selected).toEqual({ kind: "page", id: selected });
  return { ...loaded, selected, one, two };
}

/** What the state holds beside the Docs page's selected page. */
function held(app: AppStore) {
  const project = app.getState().project;
  const selected = app.getState().docsPage.selected?.id;
  const pages = (map: ReadonlyMap<number, unknown> | undefined) =>
    [...(map?.keys() ?? [])].filter((id) => id !== selected).sort();
  return {
    bodies: pages(project?.bodies),
    threads: pages(project?.pageThreads),
    comments: [...(project?.ticketComments.keys() ?? [])].sort(),
  };
}

describe("what a closed screen showed", () => {
  test("a page's body and threads go when its last view leaves the stack, not before", async () => {
    const { app, one, two } = await withPages();
    app.actions.pushDoc(one);
    app.actions.pushDoc(two);
    app.actions.pushDoc(one);
    await until(() => held(app).bodies.length === 2 && held(app).threads.length === 2);

    app.actions.popScreen();
    expect(held(app)).toMatchObject({ bodies: [one, two], threads: [one, two] });
    app.actions.popScreen();
    expect(held(app)).toMatchObject({ bodies: [one], threads: [one] });
    app.actions.popScreen();
    expect(held(app)).toMatchObject({ bodies: [], threads: [] });
  });

  test("a ticket's comments stay under a page's view and go with its detail", async () => {
    const { app, one } = await withPages();
    app.actions.pushTicket(1);
    app.actions.pushDoc(one);
    await until(() => held(app).comments.length === 1 && held(app).bodies.length === 1);

    app.actions.popScreen();
    expect(held(app)).toEqual({ bodies: [], threads: [], comments: [1] });
    app.actions.popScreen();
    expect(held(app)).toEqual({ bodies: [], threads: [], comments: [] });
  });

  test("a screen closed by its id, under the top one, lets go of what only it showed", async () => {
    const { app, one, two } = await withPages();
    const editor = app.actions.pushDocEditor(one);
    const detail = app.actions.pushTicket(1);
    app.actions.pushDoc(two);
    await until(
      () =>
        held(app).bodies.length === 2 &&
        held(app).threads.length === 2 &&
        held(app).comments.length === 1,
    );

    app.actions.closeScreen(editor.id);
    expect(held(app)).toEqual({ bodies: [two], threads: [two], comments: [1] });
    app.actions.closeScreen(detail.id);
    expect(held(app)).toEqual({ bodies: [two], threads: [two], comments: [] });
  });

  test("another page shown in place of the stack lets go of what only its screens showed", async () => {
    const { app, one } = await withPages();
    app.actions.pushTicket(1);
    app.actions.pushDoc(one);
    await until(() => held(app).comments.length === 1 && held(app).bodies.length === 1);
    app.actions.showPage("tickets");
    expect(held(app)).toEqual({ bodies: [], threads: [], comments: [] });
  });

  test("the Docs page's selected page keeps its body when a view of it closes", async () => {
    const { app, selected } = await withPages();
    app.actions.pushDoc(selected);
    await until(() => app.getState().project?.pageThreads.has(selected) === true);
    app.actions.popScreen();
    expect(app.getState().project?.bodies.has(selected)).toBe(true);
    expect(app.getState().project?.pageThreads.get(selected)).toHaveLength(1);
  });

  test("a closed detail keeps the change marks: a comment from elsewhere is marked, the TUI's own is not", async () => {
    const { app, handle } = await withPages();
    app.actions.pushTicket(1);
    await until(() => held(app).comments.length === 1);
    const own = await app.actions.addTicketComment(1, "From the TUI");
    expect(own).toBeDefined();
    app.actions.popScreen();
    expect(held(app).comments).toEqual([]);
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().refreshChanges.tickets.has(1)).toBe(false);

    const elsewhere = await addTicketComment(handle, 1, "From elsewhere");
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().refreshChanges.tickets.has(1)).toBe(true);
    app.actions.pushTicket(1);
    await until(() => held(app).comments.length === 1);
    expect([...app.getState().refreshChanges.ticketComments]).toEqual([elsewhere.id]);
  });
});

describe("ticks across a refresh", () => {
  test("a tick sent on the body seen before a refresh that read the page again writes nothing", async () => {
    const { app, handle, one } = await withPages();
    await createPage(handle, { name: "Tasks", body: "- [ ] First\n- [ ] Second" });
    expect(await app.actions.refresh()).toBe(true);
    const tasks = app.getState().project?.pages.find((page) => page.name === "Tasks")?.id ?? -1;
    expect(tasks).not.toBe(one);
    app.actions.pushDoc(tasks);
    await until(() => app.getState().project?.bodies.has(tasks) === true);
    const seen = app.getState().project?.bodies.get(tasks)?.etag ?? "";
    expect(await app.actions.tickTask(tasks, 0, seen)).toBeDefined();
    expect(await app.actions.refresh()).toBe(true);

    expect(await app.actions.tickTask(tasks, 1, seen)).toBeUndefined();
    expect(app.getState().notice).toBe(
      'page "Tasks" changed elsewhere and was read again; nothing was ticked',
    );
    expect((await getPage(handle, tasks)).body).toBe("- [x] First\n- [ ] Second");
  });
});
