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

const NAMES = ["Backlog", "Todo", "In progress", "Done", "Won't do"];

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

  test("addresses statuses by name, ignoring case", async () => {
    await withStore(async (store) => {
      expect((await renameStatus(store, "in PROGRESS", "Doing")).name).toBe("Doing");
      await moveStatus(store, "doing", "before", "TODO");
      expect(await names(store)).toEqual(["Backlog", "Doing", "Todo", "Done", "Won't do"]);
      expect((await setStartingStatus(store, "done")).name).toBe("Done");
      expect((await removeStatus(store, "TODO", "doing")).movedTo.name).toBe("Doing");
    });
  });

  test("a status the call acts on that does not exist is not-found, and lists the names", async () => {
    await withStore(async (store) => {
      for (const call of [
        () => renameStatus(store, "Review", "Next"),
        () => moveStatus(store, "Review", "after", "Todo"),
        () => removeStatus(store, "Review"),
        () => setStartingStatus(store, "Review"),
      ]) {
        const error = await rejectionOf(call());
        expect(error.code).toBe("not-found");
        expect(error.details).toEqual({ name: "Review", statuses: NAMES });
      }
    });
  });

  test("a missing status given as a value is a validation error", async () => {
    await withStore(async (store) => {
      for (const call of [
        () => moveStatus(store, "Done", "after", "Review"),
        () => removeStatus(store, "Done", "Review"),
      ]) {
        const error = await rejectionOf(call());
        expect(error.code).toBe("validation");
        expect(error.details).toEqual({ rule: "unknown-status", name: "Review", statuses: NAMES });
      }
      expect(await names(store)).toEqual(NAMES);
    });
  });

  test("a missing status to remove is not-found even when the move target is missing too", async () => {
    await withStore(async (store) => {
      expect((await rejectionOf(removeStatus(store, "Review", "Later"))).code).toBe("not-found");
    });
  });

  test("removing with no target moves the tickets to Backlog", async () => {
    await withStore(async (store) => {
      const removal = await removeStatus(store, "In progress");
      expect([removal.removed.name, removal.movedTo.name, removal.movedTicketIds]).toEqual([
        "In progress",
        "Backlog",
        [],
      ]);
    });
  });

  test("adding checks the name and the category", async () => {
    await withStore(async (store) => {
      expect((await addStatus(store, "Review", "started")).position).toBe(5);
      expect((await rejectionOf(addStatus(store, "review", "started"))).code).toBe("name-taken");
      const error = await rejectionOf(addStatus(store, "Later", "someday"));
      expect([error.code, error.details.rule]).toEqual(["validation", "status-category"]);
    });
  });

  test("the result is plain JSON", async () => {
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
