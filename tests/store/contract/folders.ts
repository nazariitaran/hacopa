import { describe, expect, test } from "bun:test";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 24, 9, 30);

/** The paths of every folder, in tree order. */
async function paths(store: Store): Promise<string[]> {
  return (await store.listFolders()).map((f) => f.path);
}

/** A snapshot of everything a folder write could change. */
async function contents(store: Store): Promise<unknown> {
  return [await store.listFolders(), await store.listPages()];
}

/** Guide/Setup, Guide/Setup/Linux, Guide/Usage, Notes, and pages in Guide/Setup and Notes. */
async function tree(store: Store): Promise<void> {
  await store.createFolder("Guide/Setup/Linux");
  await store.createFolder("Guide/Usage");
  await store.createFolder("Notes");
  await store.createPage({ name: "Install", folder: "Guide/Setup" }, NOW);
  await store.createPage({ name: "Ideas", folder: "Notes" }, NOW);
}

export function folderContract(factory: StoreFactory): void {
  describe("folders", () => {
    describe("listing", () => {
      test("a new project has none", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listFolders()).toEqual([]);
        });
      });

      test("every folder in tree order, each with the pages directly in it", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          await store.createFolder("apps");
          await store.createFolder("Über");
          const folders = await store.listFolders();
          expect(folders.map(({ path, pages }) => [path, pages])).toEqual([
            ["apps", 0],
            ["Guide", 0],
            ["Guide/Setup", 1],
            ["Guide/Setup/Linux", 0],
            ["Guide/Usage", 0],
            ["Notes", 1],
            ["Über", 0],
          ]);
          expect(folders[2]).toEqual({
            id: 2,
            name: "Setup",
            path: "Guide/Setup",
            pages: 1,
            archived: false,
          });
        });
      });
    });

    describe("creating", () => {
      test("creates every folder of the path that does not exist yet and returns the last", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.createFolder("Guide")).toEqual({
            id: 1,
            name: "Guide",
            path: "Guide",
            pages: 0,
            archived: false,
          });
          expect(await store.createFolder("guide/Setup/Linux")).toEqual({
            id: 3,
            name: "Linux",
            path: "Guide/Setup/Linux",
            pages: 0,
            archived: false,
          });
          expect(await paths(store)).toEqual(["Guide", "Guide/Setup", "Guide/Setup/Linux"]);
        });
      });

      test("a path that exists, in any case, is name-taken and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          for (const path of ["Guide", "guide/setup", "GUIDE/Setup/linux"]) {
            const error = await rejectionOf(store.createFolder(path));
            expect(error.code).toBe("name-taken");
          }
          const error = await rejectionOf(store.createFolder("guide/setup"));
          expect(error.details).toEqual({ path: "Guide/Setup" });
          expect(await contents(store)).toEqual(before);
        });
      });

      test("two top-level folders cannot be Notes and notes, nor Ärger and ärger", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Notes");
          await store.createFolder("Ärger");
          expect((await rejectionOf(store.createFolder("notes"))).code).toBe("name-taken");
          expect((await rejectionOf(store.createFolder("ärger"))).code).toBe("name-taken");
          expect(await paths(store)).toEqual(["Notes", "Ärger"]);
        });
      });

      test("two folders Notes under different parents can", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Notes");
          await store.createFolder("Work/Notes");
          await store.createFolder("Home/notes");
          expect(await paths(store)).toEqual(["Home", "Home/notes", "Notes", "Work", "Work/Notes"]);
        });
      });

      test("a folder and a page may share a name", async () => {
        await withNewStore(factory, async (store) => {
          await store.createPage({ name: "Guide" }, NOW);
          await store.createFolder("Guide");
          expect(await paths(store)).toEqual(["Guide"]);
        });
      });

      test("a name that breaks a rule is refused with folder-name and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const bad = [
            "",
            "Guide/",
            "/Guide",
            "Guide//Setup",
            " ",
            "Two\nlines",
            "Esc\u001b[31m",
            "a|b",
            "a[b",
            "a]b",
            "#tag",
            "x".repeat(81),
          ];
          for (const path of bad) {
            const error = await rejectionOf(store.createFolder(path));
            expect([path, error.code, error.details]).toEqual([
              path,
              "validation",
              { rule: "folder-name" },
            ]);
          }
          expect(await store.listFolders()).toEqual([]);
        });
      });

      test("a name holds at most 80 characters, each counted once whatever its size", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("x".repeat(80));
          await store.createFolder("🙂".repeat(80));
          await store.createFolder("a#b");
          expect(await store.listFolders()).toHaveLength(3);
          const error = await rejectionOf(store.createFolder("🙂".repeat(81)));
          expect(error.details).toEqual({ rule: "folder-name" });
        });
      });
    });

    describe("getting", () => {
      test("by id, and by path with each name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const setup = { id: 2, name: "Setup", path: "Guide/Setup", pages: 1, archived: false };
          expect(await store.getFolder(2)).toEqual(setup);
          expect(await store.getFolder("GUIDE/setup")).toEqual(setup);
        });
      });

      test("a folder that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          for (const [folder, details] of [
            ["Guide/Nope", { path: "Guide/Nope" }],
            ["Setup", { path: "Setup" }],
            ["", { path: "" }],
            ["Guide/", { path: "Guide/" }],
            ["Guide//Setup", { path: "Guide//Setup" }],
            [99, { id: 99 }],
            [0, { id: 0 }],
          ] as const) {
            const error = await rejectionOf(store.getFolder(folder));
            expect([error.code, error.details]).toEqual(["not-found", details]);
          }
        });
      });
    });

    describe("renaming", () => {
      test("changes the path of the folder and of everything below it", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const install = await store.getPage("Install");
          expect(await store.renameFolder("guide", "Manual")).toEqual({
            id: 1,
            name: "Manual",
            path: "Manual",
            pages: 0,
            archived: false,
          });
          expect(await paths(store)).toEqual([
            "Manual",
            "Manual/Setup",
            "Manual/Setup/Linux",
            "Manual/Usage",
            "Notes",
          ]);
          expect(await store.getPage("Install")).toEqual({ ...install, folder: "Manual/Setup" });
        });
      });

      test("may change only the case, and to the same name changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          expect((await store.renameFolder("Notes", "notes")).path).toBe("notes");
          expect((await store.renameFolder(5, "notes")).path).toBe("notes");
        });
      });

      test("to a name a sibling has, in any case, is name-taken and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          const error = await rejectionOf(store.renameFolder("Guide/Usage", "SETUP"));
          expect([error.code, error.details]).toEqual(["name-taken", { path: "Guide/Setup" }]);
          expect((await rejectionOf(store.renameFolder("Notes", "guide"))).code).toBe("name-taken");
          expect(await contents(store)).toEqual(before);
        });
      });

      test("to a name a folder elsewhere has is allowed", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          expect((await store.renameFolder("Guide/Usage", "Notes")).path).toBe("Guide/Notes");
        });
      });

      test("a bad new name is refused, and a folder that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const bad = await rejectionOf(store.renameFolder("Notes", "a/b"));
          expect([bad.code, bad.details]).toEqual(["validation", { rule: "folder-name" }]);
          const missing = await rejectionOf(store.renameFolder("Nope", "Next"));
          expect([missing.code, missing.details]).toEqual(["not-found", { path: "Nope" }]);
        });
      });
    });

    describe("moving", () => {
      test("into another folder or to the top level, with everything in it", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          expect(await store.moveFolder("Guide/Setup", "notes")).toEqual({
            id: 2,
            name: "Setup",
            path: "Notes/Setup",
            pages: 1,
            archived: false,
          });
          expect(await paths(store)).toEqual([
            "Guide",
            "Guide/Usage",
            "Notes",
            "Notes/Setup",
            "Notes/Setup/Linux",
          ]);
          expect((await store.getPage("Install")).folder).toBe("Notes/Setup");
          expect((await store.moveFolder(3, "")).path).toBe("Linux");
          expect((await store.moveFolder("Linux", 4)).path).toBe("Guide/Usage/Linux");
        });
      });

      test("leaves the pages' etags and update times as they were", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await store.getPage("Install");
          await store.moveFolder("Guide", "Notes");
          const after = await store.getPage("Install");
          expect([after.etag, after.updated]).toEqual([before.etag, before.updated]);
        });
      });

      test("into itself or a folder below it is folder-cycle and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          for (const target of ["Guide", "Guide/Setup", "guide/setup/linux", 1, 3]) {
            const error = await rejectionOf(store.moveFolder("Guide", target));
            expect([target, error.code, error.details]).toEqual([
              target,
              "validation",
              { rule: "folder-cycle" },
            ]);
          }
          expect(await contents(store)).toEqual(before);
        });
      });

      test("into the folder that holds it already changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          expect((await store.moveFolder("Guide/Setup", "Guide")).path).toBe("Guide/Setup");
          expect((await store.moveFolder("Notes", "")).path).toBe("Notes");
          expect(await contents(store)).toEqual(before);
        });
      });

      test("next to a folder of the same name, in any case, is name-taken and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          await store.createFolder("Notes/setup");
          const before = await contents(store);
          const error = await rejectionOf(store.moveFolder("Guide/Setup", "Notes"));
          expect([error.code, error.details]).toEqual(["name-taken", { path: "Notes/setup" }]);
          expect(await contents(store)).toEqual(before);
        });
      });

      test("to a folder that does not exist is unknown-folder; a missing folder is not found", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const unknown = await rejectionOf(store.moveFolder("Notes", "Guide/Nope"));
          expect([unknown.code, unknown.details]).toEqual([
            "validation",
            { rule: "unknown-folder", path: "Guide/Nope" },
          ]);
          const byId = await rejectionOf(store.moveFolder("Notes", 99));
          expect(byId.details).toEqual({ rule: "unknown-folder", id: 99 });
          const missing = await rejectionOf(store.moveFolder("Nope", ""));
          expect([missing.code, missing.details]).toEqual(["not-found", { path: "Nope" }]);
        });
      });
    });

    describe("deleting", () => {
      test("deletes the folders and the pages below it and returns them", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Guide/Setup");
          await store.createFolder("Guide/Usage");
          await store.createFolder("Notes");
          for (const [name, folder] of [
            ["Overview", "Guide"],
            ["Install", "Guide/Setup"],
            ["Linux", "Guide/Setup"],
            ["basics", "Guide/Usage"],
            ["Advanced", "Guide/Usage"],
            ["Ideas", "Notes"],
            ["Home", ""],
          ]) {
            await store.createPage({ name: name ?? "", folder: folder ?? "" }, NOW);
          }
          expect(await store.deleteFolder("guide")).toEqual({
            deleted: { id: 1, name: "Guide", path: "Guide", pages: 1, archived: false },
            folders: ["Guide/Setup", "Guide/Usage"],
            pages: ["Install", "Linux", "Advanced", "basics", "Overview"],
          });
          expect(await paths(store)).toEqual(["Notes"]);
          expect((await store.listPages()).map((p) => p.name)).toEqual(["Ideas", "Home"]);
          expect((await rejectionOf(store.getPage("Install"))).code).toBe("not-found");
        });
      });

      test("a deleted folder's id is never given again", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          await store.deleteFolder("Notes");
          expect((await store.createFolder("Notes")).id).toBe(6);
        });
      });

      test("a folder that does not exist is not found and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          for (const path of ["Guide/Nope", "Guide/", " ", "#x"]) {
            const error = await rejectionOf(store.deleteFolder(path));
            expect([error.code, error.details]).toEqual(["not-found", { path }]);
          }
          expect(await contents(store)).toEqual(before);
        });
      });
    });

    describe("closing in the Docs tree", () => {
      test("a folder starts open; closing and opening it changes no other folder", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          expect(await store.listCollapsedFolders()).toEqual([]);
          await store.setFoldersCollapsed([5, 1, 2], true);
          expect(await store.listCollapsedFolders()).toEqual([1, 2, 5]);
          await store.setFoldersCollapsed([2], false);
          expect(await store.listCollapsedFolders()).toEqual([1, 5]);
          expect(await contents(store)).toEqual(before);
        });
      });

      test("a closed folder stays closed through a rename and a move, and an id no folder has is skipped", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          await store.setFoldersCollapsed([2, 99], true);
          await store.renameFolder(2, "Install");
          await store.moveFolder(2, "Notes");
          expect(await store.listCollapsedFolders()).toEqual([2]);
          await store.deleteFolder("Notes");
          expect(await store.listCollapsedFolders()).toEqual([]);
        });
      });

      test("closed folders last when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await tree(store);
          await store.setFoldersCollapsed([4], true);
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await store.listCollapsedFolders()).toEqual([4]);
        });
      });
    });

    test("folders last when the project is opened again", async () => {
      const project = await withNewStore(factory, async (store, project) => {
        await tree(store);
        await store.renameFolder("Notes", "Journal");
        await store.moveFolder("Guide/Usage", "Journal");
        return project;
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await paths(store)).toEqual([
          "Guide",
          "Guide/Setup",
          "Guide/Setup/Linux",
          "Journal",
          "Journal/Usage",
        ]);
      });
    });
  });
}
