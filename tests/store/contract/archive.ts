import { describe, expect, test } from "bun:test";
import type { PageThreadAnchor } from "../../../src/core/entities/comment.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 11, 8, 9, 30);

const ANCHOR: PageThreadAnchor = {
  segmentKey: "p:0",
  start: 0,
  end: 5,
  quote: "Hello",
  prefix: "",
  suffix: "",
  detached: false,
};

/**
 * Folders 1 Old, 2 Old/Inner, 3 Live; pages 1 Retired in Old/Inner, 2 Note in Old, 3 Current in
 * Live, 4 Top at the top level; a thread on each of Retired and Current.
 */
async function tree(store: Store): Promise<void> {
  await store.createFolder("Old/Inner");
  await store.createFolder("Live");
  await store.createPage({ name: "Retired", folder: "Old/Inner", body: "Hello" }, NOW);
  await store.createPage({ name: "Note", folder: "Old" }, NOW);
  await store.createPage({ name: "Current", folder: "Live", body: "Hello" }, NOW);
  await store.createPage({ name: "Top" }, NOW);
  await store.createPageThread("Retired", [ANCHOR], "On retired", null, NOW);
  await store.createPageThread("Current", [ANCHOR], "On current", null, NOW);
}

async function archivedState(store: Store): Promise<[string, boolean][]> {
  const folders = await store.listFolders({ includeArchived: true });
  const pages = await store.listPages({ includeArchived: true });
  return [
    ...folders.map((f): [string, boolean] => [f.path, f.archived]),
    ...pages.map((p): [string, boolean] => [p.name, p.archived]),
  ];
}

export function archiveContract(factory: StoreFactory): void {
  describe("archiving", () => {
    test("a folder takes every folder and page below it along, and gives them back", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        const before = await store.getPage("Retired");
        const archived = await store.setFolderArchived("Old", true);
        expect(archived).toEqual({
          folder: { id: 1, name: "Old", path: "Old", pages: 1, archived: true },
          folders: ["Old/Inner"],
          pages: ["Retired", "Note"],
        });
        expect(await archivedState(store)).toEqual([
          ["Live", false],
          ["Old", true],
          ["Old/Inner", true],
          ["Current", false],
          ["Retired", true],
          ["Note", true],
          ["Top", false],
        ]);
        const after = await store.getPage("Retired");
        expect([after.etag, after.updated]).toEqual([before.etag, before.updated]);

        await store.setFolderArchived("Old", false);
        expect((await archivedState(store)).every(([, flag]) => !flag)).toBe(true);
      });
    });

    test("a page alone, its etag and update time kept", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        const before = await store.getPage("Top");
        const page = await store.setPageArchived("Top", true);
        expect(page).toEqual({ ...before, archived: true });
        expect(await store.setPageArchived(4, true)).toEqual(page);
        expect(await store.setPageArchived(4, false)).toEqual(before);
      });
    });

    test("a page unarchived out of an archived folder moves to the top level", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setFolderArchived("Old", true);
        const before = await store.getPage("Retired");
        const page = await store.setPageArchived("Retired", false);
        expect(page).toEqual({ ...before, folder: null, archived: false });
        expect(await archivedState(store)).toContainEqual(["Old/Inner", true]);
      });
    });

    test("a folder in an archived folder cannot be unarchived on its own", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setFolderArchived("Old", true);
        const folder = await rejectionOf(store.setFolderArchived("Old/Inner", false));
        expect([folder.code, folder.details]).toEqual(["archived", { folderId: 1, path: "Old" }]);
        expect(await store.getPage("Retired")).toMatchObject({ archived: true });
      });
    });

    test("lists leave archived folders and pages out unless asked", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setFolderArchived("Old/Inner", true);
        await store.setPageArchived("Top", true);
        expect((await store.listFolders()).map((f) => [f.path, f.pages])).toEqual([
          ["Live", 1],
          ["Old", 1],
        ]);
        expect(
          (await store.listFolders({ includeArchived: true })).map((f) => [f.path, f.pages]),
        ).toEqual([
          ["Live", 1],
          ["Old", 1],
          ["Old/Inner", 1],
        ]);
        expect((await store.listPages()).map((p) => p.name)).toEqual(["Current", "Note"]);
        expect((await store.listPages({ folder: "Old" })).map((p) => p.name)).toEqual(["Note"]);
        expect(
          (await store.listPages({ folder: "Old", includeArchived: true })).map((p) => p.name),
        ).toEqual(["Retired", "Note"]);
        expect((await store.readAllPages()).map((p) => p.name)).toEqual(["Current", "Note"]);
        expect((await store.readAllPages({ includeArchived: true })).map((p) => p.name)).toEqual([
          "Current",
          "Retired",
          "Note",
          "Top",
        ]);
        expect((await store.getPage("Retired")).archived).toBe(true);
        expect((await store.getFolder("Old/Inner")).archived).toBe(true);
      });
    });

    test("a live folder counts only its live pages unless asked", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setPageArchived("Note", true);
        expect((await store.getFolder("Old")).archived).toBe(false);
        expect((await store.listFolders()).find((f) => f.path === "Old")?.pages).toBe(0);
        expect(
          (await store.listFolders({ includeArchived: true })).find((f) => f.path === "Old")?.pages,
        ).toBe(1);
      });
    });

    test("an archived page refuses every write but its deletion", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setFolderArchived("Old", true);
        const before = await archivedState(store);
        const page = await store.getPage("Retired");
        for (const write of [
          store.writePageBody("Retired", "x", NOW),
          store.writePageBody(1, "x", NOW, page.etag),
          store.renamePage("Retired", "Other", NOW),
          store.renamePage("Retired", "Retired", NOW),
          store.movePage("Retired", ""),
        ]) {
          const error = await rejectionOf(write);
          expect([error.code, error.details]).toEqual(["archived", { id: 1 }]);
        }
        expect(await store.getPage("Retired")).toEqual(page);
        expect(await archivedState(store)).toEqual(before);
        expect((await store.deletePage("Retired")).deleted.name).toBe("Retired");
      });
    });

    test("an archived folder refuses every write but its deletion", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setFolderArchived("Old", true);
        const cases: [Promise<unknown>, Record<string, string | number>][] = [
          [store.renameFolder("Old", "Older"), { id: 1, path: "Old" }],
          [store.moveFolder("Old/Inner", ""), { id: 2, path: "Old/Inner" }],
          [store.moveFolder("Live", "Old"), { id: 1, path: "Old" }],
          [store.movePage("Top", "Old/Inner"), { id: 2, path: "Old/Inner" }],
          [store.createPage({ name: "New", folder: "Old" }, NOW), { id: 1, path: "Old" }],
          [store.createFolder("Old/Inner/Deeper"), { id: 2, path: "Old/Inner" }],
        ];
        for (const [write, details] of cases) {
          const error = await rejectionOf(write);
          expect([error.code, error.details]).toEqual(["archived", details]);
        }
        expect((await store.listFolders({ includeArchived: true })).map((f) => f.path)).toEqual([
          "Live",
          "Old",
          "Old/Inner",
        ]);
        const deletion = await store.deleteFolder("Old");
        expect(deletion.pages).toEqual(["Retired", "Note"]);
      });
    });

    test("an archived page's threads can be read, and nothing else", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setPageArchived("Current", true);
        for (const write of [
          store.createPageThread("Current", [ANCHOR], "More", null, NOW),
          store.replyToPageThread(2, "Reply", null, NOW),
          store.setPageThreadResolved(2, true, NOW),
          store.deletePageThread(2),
        ]) {
          const error = await rejectionOf(write);
          expect([error.code, error.details]).toEqual(["archived", { id: 3 }]);
        }
        expect((await store.getPageThread(2)).comments).toHaveLength(1);
        expect((await store.listPageThreads()).map((t) => t.id)).toEqual([1]);
        expect((await store.listPageThreads({ includeArchived: true })).map((t) => t.id)).toEqual([
          1, 2,
        ]);
        expect((await store.listPageThreads({ page: "Current" })).map((t) => t.id)).toEqual([2]);
        expect(await store.replyToPageThread(1, "Still live", null, NOW)).toMatchObject({ id: 1 });
      });
    });

    test("a name an archived page or folder holds is taken, and the error says so", async () => {
      await withNewStore(factory, async (store) => {
        await tree(store);
        await store.setFolderArchived("Old", true);
        const page = await rejectionOf(store.createPage({ name: "retired" }, NOW));
        expect([page.code, page.message, page.details]).toEqual([
          "name-taken",
          'an archived page is already named "Retired"',
          { name: "Retired", archived: true },
        ]);
        const folder = await rejectionOf(store.createFolder("old"));
        expect([folder.code, folder.message, folder.details]).toEqual([
          "name-taken",
          'an archived folder already has the path "Old"',
          { path: "Old", archived: true },
        ]);
        const renamed = await rejectionOf(store.renameFolder("Live", "OLD"));
        expect(renamed.details).toEqual({ path: "Old", archived: true });
      });
    });

    test("the flags last when the project is opened again", async () => {
      const [project, before] = await withNewStore(factory, async (store, project) => {
        await tree(store);
        await store.setFolderArchived("Old", true);
        return [project, await archivedState(store)] as const;
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await archivedState(store)).toEqual(before);
      });
    });
  });
}
