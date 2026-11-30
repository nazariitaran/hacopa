import { afterEach, describe, expect, test } from "bun:test";
import { addTicketComment, createPageThread } from "../../../src/service/comments.ts";
import { createFolder } from "../../../src/service/folders.ts";
import { createPage, deletePage, getPage } from "../../../src/service/pages.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { anchorFor, closeHandles, loadedApp } from "./helpers.ts";

afterEach(closeHandles);

async function until(check: () => boolean): Promise<void> {
  for (let tries = 0; tries < 400 && !check(); tries++) await Bun.sleep(5);
  expect(check()).toBe(true);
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

/** Top at the top level, Setup in Guides, Inner in Guides/Deep, and an empty Archive folder. */
async function guides() {
  const loaded = await loadedApp(0, async (handle) => {
    for (const path of ["Guides/Deep", "Archive"]) await createFolder(handle, path);
    await createPage(handle, { name: "Top", body: "The top page" });
    await createPage(handle, { name: "Setup", folder: "Guides", body: "How to set up" });
    await createPage(handle, { name: "Inner", folder: "Guides/Deep", body: "Deep inside" });
  });
  const named = (name: string) => {
    const found = loaded.app.getState().project?.pages.find((page) => page.name === name);
    if (found === undefined) throw new Error(`no page is named ${name}`);
    return found;
  };
  const bodyIds = () => [...(loaded.app.getState().project?.bodies.keys() ?? [])];
  loaded.app.actions.showPage("docs");
  return { ...loaded, named, bodyIds };
}

describe("the bodies of the Docs page", () => {
  test("a rename or a move of the shown page leaves its body with the page's new etag", async () => {
    const { app, handle, named } = await guides();
    const inner = named("Inner");
    expect(app.getState().docsPage.selected).toEqual({ kind: "page", id: inner.id });
    const bodyEtag = () => app.getState().project?.bodies.get(inner.id)?.etag;
    await until(() => bodyEtag() !== undefined);
    expect(bodyEtag()).toBe((await getPage(handle, inner.id)).etag);
    await app.actions.renamePage(inner.id, "Core");
    expect(bodyEtag()).not.toBe(inner.etag);
    expect(bodyEtag()).toBe((await getPage(handle, inner.id)).etag);
    await app.actions.movePage(inner.id, null);
    expect(bodyEtag()).toBe((await getPage(handle, inner.id)).etag);
    expect(app.getState().project?.bodies.get(inner.id)?.body).toBe("Deep inside");
  });

  test("a write keeps only the bodies of the pages on show that still exist", async () => {
    const { app, named, bodyIds } = await guides();
    const inner = named("Inner");
    app.actions.pushDoc(inner.id);
    await until(() => bodyIds().length === 1);
    app.actions.popScreen();
    expect(bodyIds()).toEqual([inner.id]);
    await app.actions.createPage("Fresh", null);
    const fresh = named("Fresh");
    expect(bodyIds()).toEqual([fresh.id]);
    await app.actions.deletePage(fresh.id);
    expect(app.getState().docsPage.selected).toEqual({ kind: "page", id: named("Top").id });
    await until(() => bodyIds().length > 0);
    expect(bodyIds()).toEqual([named("Top").id]);
  });

  test("a page left before its body is read is neither read nor kept", async () => {
    const { app, handle, named, bodyIds, logText } = await guides();
    const gone = named("Setup");
    const guidesFolder = app.getState().project?.folders.find((each) => each.path === "Guides");
    await deletePage(handle, gone.id);
    app.actions.selectDoc({ kind: "page", id: gone.id });
    app.actions.selectDoc({ kind: "folder", id: guidesFolder?.id ?? -1 });
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().notice).toBeNull();
    expect(bodyIds()).toEqual([]);
    expect(logText()).not.toContain("tui.error");
  });
});
