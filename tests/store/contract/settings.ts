import { describe, expect, test } from "bun:test";
import type { StartupPage } from "../../../src/core/entities/project.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

export function settingsContract(factory: StoreFactory): void {
  describe("project settings", () => {
    test("a new project has its name and no other setting", async () => {
      await withNewStore(factory, async (store, project) => {
        expect(await store.getProjectSettings()).toEqual({ name: project.name });
      });
    });

    test("the startup page and the theme are set, kept on reopening, and removed again", async () => {
      const project = await withNewStore(factory, async (store, project) => {
        await store.setStartupPage("docs");
        expect(await store.getProjectSettings()).toEqual({
          name: project.name,
          startupPage: "docs",
        });
        await store.setProjectTheme("light");
        return project;
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await store.getProjectSettings()).toEqual({
          name: project.name,
          startupPage: "docs",
          theme: "light",
        });
        await store.setStartupPage("board");
        expect(await store.getProjectSettings()).toMatchObject({ startupPage: "board" });
        await store.setStartupPage(undefined);
        expect(await store.getProjectSettings()).toEqual({ name: project.name, theme: "light" });
        await store.setProjectTheme(undefined);
        expect(await store.getProjectSettings()).toEqual({ name: project.name });
      });
    });

    test("the days after which Done tickets hide are set, kept on reopening, and removed again", async () => {
      const project = await withNewStore(factory, async (store, project) => {
        await store.setHideDoneAfterDays(30);
        expect(await store.getProjectSettings()).toEqual({
          name: project.name,
          hideDoneAfterDays: 30,
        });
        return project;
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await store.getProjectSettings()).toMatchObject({ hideDoneAfterDays: 30 });
        await store.setHideDoneAfterDays(undefined);
        expect(await store.getProjectSettings()).toEqual({ name: project.name });
      });
    });

    test("a rename shows in the settings", async () => {
      await withNewStore(factory, async (store) => {
        await store.renameProject("renamed");
        expect((await store.getProjectSettings()).name).toBe("renamed");
      });
    });

    test("an invalid startup page, theme or number of days is refused and changes nothing", async () => {
      await withNewStore(factory, async (store, project) => {
        const page = await rejectionOf(store.setStartupPage("tickets" as StartupPage));
        expect([page.code, page.details.rule]).toEqual(["validation", "startup-page"]);
        for (const theme of ["", " ", "a\nb", "nope"]) {
          const refused = await rejectionOf(store.setProjectTheme(theme));
          expect([refused.code, refused.details.rule]).toEqual(["validation", "theme-name"]);
        }
        for (const days of [0, 1.5, 10_000]) {
          const refused = await rejectionOf(store.setHideDoneAfterDays(days));
          expect([refused.code, refused.details.rule]).toEqual(["validation", "hide-done-days"]);
        }
        expect(await store.getProjectSettings()).toEqual({ name: project.name });
      });
    });
  });
}
