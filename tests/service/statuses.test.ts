import { describe, expect, test } from "bun:test";
import {
  addStatus,
  listStatuses,
  moveStatus,
  removeStatus,
  renameStatus,
  setStartingStatus,
} from "../../src/service/statuses.ts";
import { createProjectDatabase } from "../../src/store/sqlite/sqlite-store.ts";
import type { Store } from "../../src/store/store.ts";
import { newProject, rejectionOf } from "../store/contract/helpers.ts";

async function withStore(use: (store: Store) => Promise<void>): Promise<void> {
  const store = await createProjectDatabase(newProject());
  try {
    await use(store);
  } finally {
    await store.close();
  }
}

async function names(store: Store): Promise<string[]> {
  return (await listStatuses(store)).map((s) => s.name);
}

describe("the status service", () => {
  test("lists a new project's statuses with their categories, Todo starting", async () => {
    await withStore(async (store) => {
      const statuses = await listStatuses(store);
      expect(statuses.map((s) => [s.name, s.category, s.isStarting])).toEqual([
        ["Backlog", "backlog", false],
        ["Todo", "unstarted", true],
        ["In progress", "started", false],
        ["Done", "complete", false],
        ["Won't do", "complete", false],
      ]);
    });
  });

  test("adds, renames, moves, sets the starting status and removes, by name ignoring case", async () => {
    await withStore(async (store) => {
      expect((await addStatus(store, "Review", "started")).position).toBe(5);
      expect((await renameStatus(store, "in PROGRESS", "Doing")).name).toBe("Doing");
      await moveStatus(store, "review", "after", "DOING");
      expect(await names(store)).toEqual([
        "Backlog",
        "Todo",
        "Doing",
        "Review",
        "Done",
        "Won't do",
      ]);
      expect((await setStartingStatus(store, "done")).name).toBe("Done");
      expect((await removeStatus(store, "TODO", "doing")).movedTo.name).toBe("Doing");
      expect((await removeStatus(store, "review")).movedTo.name).toBe("Backlog");
      expect(await names(store)).toEqual(["Backlog", "Doing", "Done", "Won't do"]);
    });
  });

  test("passes the store's errors on", async () => {
    await withStore(async (store) => {
      expect((await rejectionOf(addStatus(store, "review", "someday"))).code).toBe("validation");
      expect((await rejectionOf(renameStatus(store, "Review", "Next"))).code).toBe("not-found");
    });
  });

  test("the results are plain JSON with camelCase fields", async () => {
    await withStore(async (store) => {
      const statuses = await listStatuses(store);
      expect(JSON.parse(JSON.stringify(statuses))).toEqual(statuses);
      expect(Object.keys(statuses[0] ?? {})).toEqual([
        "id",
        "name",
        "category",
        "position",
        "isStarting",
        "isFixed",
      ]);
      const removal = await removeStatus(store, "Won't do", "Done");
      expect(JSON.parse(JSON.stringify(removal))).toEqual(removal);
      expect(Object.keys(removal)).toEqual(["removed", "movedTo", "movedTicketIds"]);
    });
  });
});
