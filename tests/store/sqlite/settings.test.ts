import { Database } from "bun:sqlite";
import { describe, expect, test } from "bun:test";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject, rejectionOf } from "../contract/helpers.ts";

function rows(id: string): Record<string, string> {
  const db = new Database(projectDatabasePath(id), { readonly: true });
  try {
    const all = db
      .query<{ key: string; value: string }, []>("SELECT key, value FROM setting")
      .all();
    return Object.fromEntries(all.map((row) => [row.key, row.value]));
  } finally {
    db.close();
  }
}

function put(id: string, key: string, value: string): void {
  const db = new Database(projectDatabasePath(id));
  try {
    db.run("INSERT OR REPLACE INTO setting (key, value) VALUES (?, ?)", [key, value]);
  } finally {
    db.close();
  }
}

describe("project settings in SQLite", () => {
  test("are rows of the setting table, and an unset one has no row", async () => {
    const project = newProject("demo");
    const store = await createProjectDatabase(project);
    try {
      const fixed = { "project-id": project.id, "project-name": "demo" };
      expect(rows(project.id)).toEqual(fixed);
      await store.setStartupPage("docs");
      await store.setProjectTheme("light");
      await store.setHideDoneAfterDays(14);
      expect(rows(project.id)).toEqual({
        ...fixed,
        "startup-page": "docs",
        theme: "light",
        "hide-done-after-days": "14",
      });
      await store.setStartupPage(undefined);
      await store.setProjectTheme(undefined);
      await store.setHideDoneAfterDays(undefined);
      expect(rows(project.id)).toEqual(fixed);
    } finally {
      await store.close();
    }
  });

  test("a value that breaks its rule, written outside hacopa, is refused on read and can be replaced", async () => {
    for (const [key, value, name] of [
      ["startup-page", "tickets", "startupPage"],
      ["theme", "", "theme"],
      ["project-name", "two\nlines", "name"],
      ["hide-done-after-days", "0", "hideDoneAfterDays"],
      ["hide-done-after-days", "1e3", "hideDoneAfterDays"],
    ] as const) {
      const project = newProject("demo");
      await (await createProjectDatabase(project)).close();
      put(project.id, key, value);
      const store = await openProjectDatabase(project.id);
      try {
        const error = await rejectionOf(store.getProjectSettings());
        expect([error.code, error.details]).toEqual([
          "validation",
          { rule: "project-setting", key: name },
        ]);
        const replace = {
          startupPage: () => store.setStartupPage("docs"),
          theme: () => store.setProjectTheme(undefined),
          name: () => store.renameProject("demo"),
          hideDoneAfterDays: () => store.setHideDoneAfterDays(7),
        };
        await replace[name]();
        expect(await store.getProjectSettings()).toMatchObject({ name: "demo" });
      } finally {
        await store.close();
      }
    }
  });

  test("a write succeeds while another setting's row is invalid", async () => {
    const project = newProject("demo");
    await (await createProjectDatabase(project)).close();
    put(project.id, "theme", "");
    const store = await openProjectDatabase(project.id);
    try {
      await store.setStartupPage("docs");
      expect(rows(project.id)["startup-page"]).toBe("docs");
    } finally {
      await store.close();
    }
  });
});
