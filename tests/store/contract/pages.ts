import { describe, expect, test } from "bun:test";
import type { NewPage, PageRecord } from "../../../src/core/page.ts";
import { isEtag } from "../../../src/core/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 24, 9, 30);
const LATER = NOW + 60_000;
const iso = (ms: number) => new Date(ms).toISOString();

function create(store: Store, page: Partial<NewPage> = {}): Promise<PageRecord> {
  return store.createPage({ name: "Guide", ...page }, NOW);
}

/** A snapshot of every page, bodies included. */
function contents(store: Store): Promise<PageRecord[]> {
  return store.readAllPages();
}

/** Folders Guide, Guide/Setup and Notes; pages in each and two at the top level. */
async function tree(store: Store): Promise<void> {
  await store.createFolder("Guide/Setup");
  await store.createFolder("Notes");
  await create(store, { name: "Overview", folder: "Guide", body: "overview" });
  await create(store, { name: "linux", folder: "Guide/Setup", body: "linux" });
  await create(store, { name: "Install", folder: "Guide/Setup", body: "install" });
  await create(store, { name: "Ideas", folder: "Notes" });
  await create(store, { name: "Home", body: "home" });
  await create(store, { name: "about" });
}

const TREE_ORDER = ["Install", "linux", "Overview", "Ideas", "about", "Home"];

export function pageContract(factory: StoreFactory): void {
  describe("pages", () => {
    describe("creating", () => {
      test("at the top level, created and updated now, with an etag", async () => {
        await withNewStore(factory, async (store) => {
          const page = await create(store, { body: "# Guide\n" });
          expect(page).toEqual({
            id: 1,
            name: "Guide",
            folder: null,
            body: "# Guide\n",
            created: iso(NOW),
            updated: iso(NOW),
            etag: page.etag,
          });
          expect(Object.keys(page)).toEqual([
            "id",
            "name",
            "folder",
            "body",
            "created",
            "updated",
            "etag",
          ]);
          expect(isEtag(page.etag)).toBe(true);
        });
      });

      test("in a folder named by its path, ignoring case, or by its id", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Guide/Setup");
          expect((await create(store, { name: "a", folder: "guide/SETUP" })).folder).toBe(
            "Guide/Setup",
          );
          expect((await create(store, { name: "b", folder: 1 })).folder).toBe("Guide");
          expect((await create(store, { name: "c", folder: "" })).folder).toBeNull();
        });
      });

      test("without a body, or with an empty one, the page is empty", async () => {
        await withNewStore(factory, async (store) => {
          expect((await create(store, { name: "a" })).body).toBeNull();
          expect((await create(store, { name: "b", body: "" })).body).toBeNull();
          expect((await create(store, { name: "c", body: null })).body).toBeNull();
        });
      });

      test("in a folder that does not exist is unknown-folder and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Guide");
          for (const [folder, details] of [
            ["Guide/Nope", { rule: "unknown-folder", path: "Guide/Nope" }],
            ["Guide/", { rule: "unknown-folder", path: "Guide/" }],
            [9, { rule: "unknown-folder", id: 9 }],
          ] as const) {
            const error = await rejectionOf(create(store, { folder }));
            expect([error.code, error.details]).toEqual(["validation", details]);
          }
          expect(await store.listPages()).toEqual([]);
        });
      });

      test("Guide and guide cannot both be names, nor Ärger and ärger, in any folders", async () => {
        await withNewStore(factory, async (store) => {
          await store.createFolder("Notes");
          await create(store, { name: "Guide" });
          await create(store, { name: "Ärger", folder: "Notes" });
          for (const [name, folder, holder] of [
            ["guide", "", "Guide"],
            ["GUIDE", "Notes", "Guide"],
            ["ärger", "Notes", "Ärger"],
            ["ÄRGER", "", "Ärger"],
          ] as const) {
            const error = await rejectionOf(create(store, { name, folder }));
            expect([error.code, error.details]).toEqual(["name-taken", { name: holder }]);
          }
          expect((await store.listPages()).map((p) => p.name)).toEqual(["Ärger", "Guide"]);
        });
      });

      test("a name that breaks a rule is refused with page-name and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          for (const name of [
            "",
            "  ",
            "Two\nlines",
            "Tab\there",
            "Del\u007f",
            "a/b",
            "a|b",
            "[[x]]",
            "a]",
            "#12",
            "x".repeat(81),
            "é".repeat(81),
          ]) {
            const error = await rejectionOf(create(store, { name }));
            expect([name, error.code, error.details]).toEqual([
              name,
              "validation",
              { rule: "page-name" },
            ]);
            if (name.trim() !== "") expect(error.message).not.toContain(name);
          }
          expect(await store.listPages()).toEqual([]);
        });
      });

      test("a name holds at most 80 characters, each counted once whatever its size", async () => {
        await withNewStore(factory, async (store) => {
          for (const name of ["x".repeat(80), "🙂".repeat(80), "C# notes", "  padded "]) {
            expect((await create(store, { name })).name).toBe(name);
          }
        });
      });

      test("a deleted page's id is never given again", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { name: "a" });
          await create(store, { name: "b" });
          await store.deletePage("b");
          expect((await create(store, { name: "c" })).id).toBe(3);
        });
      });
    });

    describe("bodies", () => {
      test("a 1 MB body comes back byte for byte", async () => {
        await withNewStore(factory, async (store) => {
          const line = "Ünïcödé 🙂 text, with\ttabs and \\ backslashes\r\n";
          const body = line.repeat(Math.ceil(1_048_576 / line.length));
          await create(store, { body });
          expect((await store.getPage("Guide")).body).toBe(body);
          expect((await store.writePageBody("Guide", `${body}!`, LATER)).body).toBe(`${body}!`);
          expect((await store.readAllPages())[0]?.body).toBe(`${body}!`);
        });
      });

      test("a body holding escape sequences and control characters comes back byte for byte", async () => {
        await withNewStore(factory, async (store) => {
          const body =
            "\u001b[31mred\u001b[0m \u001b]8;;https://x\u0007link\u001b]8;;\u0007\u0000\u009b";
          await create(store, { body });
          expect((await store.getPage("Guide")).body).toBe(body);
        });
      });
    });

    describe("getting", () => {
      test("by id, and by name ignoring case whichever folder holds it", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const install = await store.getPage(3);
          expect(install).toMatchObject({
            name: "Install",
            folder: "Guide/Setup",
            body: "install",
          });
          expect(await store.getPage("INSTALL")).toEqual(install);
          expect((await store.getPage("ideas")).body).toBeNull();
        });
      });

      test("by a name outside ASCII ignoring case, also one whose lower case is ASCII", async () => {
        await withNewStore(factory, async (store) => {
          const arger = await create(store, { name: "Ärger" });
          // The Kelvin sign, whose lower case is k.
          const kelvin = await create(store, { name: "Kelvin" });
          const kiwi = await create(store, { name: "Kiwi" });
          await create(store, { name: "Arger" });
          expect((await store.getPage("ÄRGER")).id).toBe(arger.id);
          expect((await store.getPage("kelvin")).id).toBe(kelvin.id);
          expect((await store.getPage("KIWI")).id).toBe(kiwi.id);
          expect(await store.listPageThreads({ page: "KELVIN" })).toEqual([]);
          const taken = await rejectionOf(create(store, { name: "KELVIN" }));
          expect([taken.code, taken.details]).toEqual(["name-taken", { name: "Kelvin" }]);
          const renamed = await rejectionOf(store.renamePage("Kiwi", "Kelvin", LATER));
          expect([renamed.code, renamed.details]).toEqual(["name-taken", { name: "Kelvin" }]);
          const missing = await rejectionOf(store.getPage("Karger"));
          expect([missing.code, missing.details]).toEqual(["not-found", { name: "Karger" }]);
        });
      });

      test("a page that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          for (const [page, details] of [
            ["Nope", { name: "Nope" }],
            ["", { name: "" }],
            [99, { id: 99 }],
            [-1, { id: -1 }],
          ] as const) {
            const error = await rejectionOf(store.getPage(page));
            expect([error.code, error.details]).toEqual(["not-found", details]);
          }
        });
      });
    });

    describe("listing", () => {
      test("a new project has none", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listPages()).toEqual([]);
          expect(await store.readAllPages()).toEqual([]);
        });
      });

      test("in tree order: each folder's folders first, then its pages, by name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          expect((await store.listPages()).map((p) => p.name)).toEqual(TREE_ORDER);
          expect((await store.listPages("")).map((p) => p.name)).toEqual(TREE_ORDER);
        });
      });

      test("without bodies, each page as getting it gives, less its body", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const [first] = await store.listPages();
          const { body: _, ...summary } = await store.getPage("Install");
          expect(first).toEqual(summary);
          expect(Object.keys(first ?? {})).toEqual([
            "id",
            "name",
            "folder",
            "created",
            "updated",
            "etag",
          ]);
        });
      });

      test("with a folder, only the pages in it and below it", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const names = async (folder: string | number) =>
            (await store.listPages(folder)).map((p) => p.name);
          expect(await names("guide")).toEqual(["Install", "linux", "Overview"]);
          expect(await names("Guide/Setup")).toEqual(["Install", "linux"]);
          expect(await names(3)).toEqual(["Ideas"]);
          for (const path of ["Nope", "Guide/", "Guide//Setup"]) {
            const error = await rejectionOf(store.listPages(path));
            expect([error.code, error.details]).toEqual([
              "validation",
              { rule: "unknown-folder", path },
            ]);
          }
        });
      });

      test("every page with its body in one read, in tree order", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const pages = await store.readAllPages();
          expect(pages.map((p) => [p.name, p.body])).toEqual([
            ["Install", "install"],
            ["linux", "linux"],
            ["Overview", "overview"],
            ["Ideas", null],
            ["about", null],
            ["Home", "home"],
          ]);
          expect(pages[0]).toEqual(await store.getPage("Install"));
        });
      });
    });

    describe("writing a body", () => {
      test("gives a new etag and sets updated, and keeps the rest", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store, { body: "old" });
          const after = await store.writePageBody("guide", "new", LATER, before.etag);
          expect(after).toEqual({ ...before, body: "new", updated: iso(LATER), etag: after.etag });
          expect(after.etag).not.toBe(before.etag);
          expect(await store.getPage(1)).toEqual(after);
        });
      });

      test("in the same millisecond as the last write still moves updated forward", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          expect((await store.writePageBody(1, "a", NOW)).updated).toBe(iso(NOW + 1));
          expect((await store.writePageBody(1, "b", NOW)).updated).toBe(iso(NOW + 2));
        });
      });

      test("an empty body is stored as null", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { body: "text" });
          expect((await store.writePageBody(1, "", LATER)).body).toBeNull();
          await store.writePageBody(1, "text", LATER);
          expect((await store.writePageBody(1, null, LATER)).body).toBeNull();
        });
      });

      test("with a stale etag is conflict and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const loaded = await create(store, { body: "first" });
          const current = await store.writePageBody(1, "second", LATER);
          const error = await rejectionOf(store.writePageBody(1, "lost", LATER, loaded.etag));
          expect([error.code, error.details]).toEqual([
            "conflict",
            { id: 1, ifEtag: loaded.etag, etag: current.etag },
          ]);
          expect(await store.getPage(1)).toEqual(current);
        });
      });

      test("a malformed etag is refused before anything is read", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          const error = await rejectionOf(store.writePageBody(1, "x", LATER, "nope"));
          expect([error.code, error.details]).toEqual(["validation", { rule: "etag" }]);
        });
      });

      test("to a page that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.writePageBody("Nope", "x", LATER));
          expect([error.code, error.details]).toEqual(["not-found", { name: "Nope" }]);
        });
      });
    });

    describe("renaming", () => {
      test("gives a new etag and sets updated; the old name finds nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store, { body: "text" });
          const after = await store.renamePage("GUIDE", "Manual", LATER);
          expect(after).toEqual({
            ...before,
            name: "Manual",
            updated: iso(LATER),
            etag: after.etag,
          });
          expect(after.etag).not.toBe(before.etag);
          expect((await rejectionOf(store.getPage("Guide"))).code).toBe("not-found");
        });
      });

      test("may change only the case, and to the same name changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store);
          expect(await store.renamePage(1, "Guide", LATER)).toEqual(before);
          const recased = await store.renamePage(1, "guide", LATER);
          expect([recased.name, recased.etag === before.etag]).toEqual(["guide", false]);
        });
      });

      test("to a name another page has, in any case and any folder, is name-taken", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          for (const [name, holder] of [
            ["install", "Install"],
            ["HOME", "Home"],
          ] as const) {
            const error = await rejectionOf(store.renamePage("Ideas", name, LATER));
            expect([error.code, error.details]).toEqual(["name-taken", { name: holder }]);
          }
          expect(await contents(store)).toEqual(before);
        });
      });

      test("to a bad name is refused, and a page that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          const bad = await rejectionOf(store.renamePage(1, "a|b", LATER));
          expect([bad.code, bad.details]).toEqual(["validation", { rule: "page-name" }]);
          const missing = await rejectionOf(store.renamePage(7, "Next", LATER));
          expect([missing.code, missing.details]).toEqual(["not-found", { id: 7 }]);
        });
      });
    });

    describe("moving", () => {
      test("changes the folder alone: the etag and updated stay", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await store.getPage("Home");
          const moved = await store.movePage("home", "guide/setup");
          expect(moved).toEqual({ ...before, folder: "Guide/Setup" });
          expect(await store.movePage("Home", "")).toEqual(before);
          expect((await store.movePage("Home", 3)).folder).toBe("Notes");
        });
      });

      test("to a folder that does not exist is unknown-folder and writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          const error = await rejectionOf(store.movePage("Home", "Notes/Nope"));
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "unknown-folder", path: "Notes/Nope" },
          ]);
          const missing = await rejectionOf(store.movePage("Nope", "Notes"));
          expect([missing.code, missing.details]).toEqual(["not-found", { name: "Nope" }]);
          expect(await contents(store)).toEqual(before);
        });
      });
    });

    describe("deleting", () => {
      test("returns the page without its body, and it is gone", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const { body: _, ...summary } = await store.getPage("Install");
          expect(await store.deletePage("install")).toEqual({ deleted: summary });
          expect((await rejectionOf(store.getPage("Install"))).code).toBe("not-found");
          expect((await store.listPages()).map((p) => p.name)).toEqual(
            TREE_ORDER.filter((name) => name !== "Install"),
          );
          expect((await store.getFolder("Guide/Setup")).pages).toBe(1);
        });
      });

      test("a page that does not exist is not found and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await tree(store);
          const before = await contents(store);
          const error = await rejectionOf(store.deletePage(42));
          expect([error.code, error.details]).toEqual(["not-found", { id: 42 }]);
          expect(await contents(store)).toEqual(before);
        });
      });
    });

    test("pages last when the project is opened again", async () => {
      const { project, before } = await withNewStore(factory, async (store, project) => {
        await tree(store);
        await store.writePageBody("Ideas", "later", LATER);
        await store.renamePage("about", "About", LATER);
        await store.movePage("Home", "Notes");
        return { project, before: await contents(store) };
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await contents(store)).toEqual(before);
      });
    });
  });
}
