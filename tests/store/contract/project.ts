import { describe, expect, test } from "bun:test";
import { newProject, rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

export function projectContract(factory: StoreFactory): void {
  describe("the project's own record", () => {
    test("holds the id and name the project was created with", async () => {
      const project = newProject("demo");
      await withNewStore(
        factory,
        async (store) => expect(await store.getProject()).toEqual(project),
        project,
      );
    });

    test("is the same when the project is opened again", async () => {
      const project = newProject("demo");
      await withNewStore(factory, async () => {}, project);
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await store.getProject()).toEqual(project);
      });
    });

    test("a rename returns the record with the new name", async () => {
      await withNewStore(factory, async (store, project) => {
        expect(await store.renameProject("renamed")).toEqual({ id: project.id, name: "renamed" });
        expect(await store.getProject()).toEqual({ id: project.id, name: "renamed" });
      });
    });

    test("a rename lasts when the project is opened again", async () => {
      const project = await withNewStore(factory, async (store, project) => {
        await store.renameProject("renamed");
        return project;
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await store.getProject()).toEqual({ id: project.id, name: "renamed" });
      });
    });

    test("a blank name, or one with a control character, is refused on create and on rename", async () => {
      const refused = ["validation", { rule: "project-name" }];
      for (const name of ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m"]) {
        const created = await rejectionOf(factory.create(newProject(name)));
        expect([name, created.code, created.details]).toEqual([name, ...refused]);
        await withNewStore(factory, async (store, project) => {
          const renamed = await rejectionOf(store.renameProject(name));
          expect([name, renamed.code, renamed.details]).toEqual([name, ...refused]);
          expect(await store.getProject()).toEqual(project);
        });
      }
    });

    test("the schema check passes on a project this code created, and again after an open", async () => {
      const project = await withNewStore(factory, async (store, project) => {
        await store.checkSchemaVersion();
        return project;
      });
      await withOpenedStore(factory, project.id, (store) => store.checkSchemaVersion());
    });

    test("a rename that changes only the case keeps the new spelling", async () => {
      await withNewStore(factory, async (store) => {
        await store.renameProject("Demo");
        expect((await store.getProject()).name).toBe("Demo");
      });
    });
  });
}
