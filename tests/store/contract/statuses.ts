import { describe, expect, test } from "bun:test";
import type { StatusRecord } from "../../../src/core/status.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NEW_PROJECT_STATUSES: Omit<StatusRecord, "id">[] = [
  { name: "Backlog", category: "backlog", position: 0, isStarting: false, isFixed: true },
  { name: "Todo", category: "unstarted", position: 1, isStarting: true, isFixed: false },
  { name: "In progress", category: "started", position: 2, isStarting: false, isFixed: false },
  { name: "Done", category: "complete", position: 3, isStarting: false, isFixed: false },
  { name: "Won't do", category: "complete", position: 4, isStarting: false, isFixed: false },
];

function idOf(statuses: readonly StatusRecord[], name: string): number {
  const status = statuses.find((s) => s.name === name);
  if (status === undefined) throw new Error(`no status ${name} in the test project`);
  return status.id;
}

/** Looks up the ids of the statuses as they are now. */
async function idsIn(store: Store): Promise<(name: string) => number> {
  const statuses = await store.listStatuses();
  return (name) => idOf(statuses, name);
}

async function names(store: Store): Promise<string[]> {
  return (await store.listStatuses()).map((s) => s.name);
}

function withoutIds(statuses: readonly StatusRecord[]): Omit<StatusRecord, "id">[] {
  return statuses.map(({ id: _, ...rest }) => rest);
}

export function statusContract(factory: StoreFactory): void {
  describe("statuses", () => {
    describe("a new project", () => {
      test("lists Backlog, Todo, In progress, Done and Won't do, with Todo as the starting status", async () => {
        await withNewStore(factory, async (store) => {
          expect(withoutIds(await store.listStatuses())).toEqual(NEW_PROJECT_STATUSES);
        });
      });

      test("gives each status its own id", async () => {
        await withNewStore(factory, async (store) => {
          const statusIds = (await store.listStatuses()).map((s) => s.id);
          expect(new Set(statusIds).size).toBe(5);
        });
      });

      test("lists the same statuses when opened again", async () => {
        const [project, before] = await withNewStore(factory, async (store, project) => [
          project,
          await store.listStatuses(),
        ]);
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await store.listStatuses()).toEqual(before);
        });
      });
    });

    describe("adding", () => {
      test("puts the status at the end, with a new id and no flag", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const added = await store.addStatus("Review", "started");
          expect(added).toEqual({
            id: added.id,
            name: "Review",
            category: "started",
            position: 5,
            isStarting: false,
            isFixed: false,
          });
          expect(before.map((s) => s.id)).not.toContain(added.id);
          expect(await store.listStatuses()).toEqual([...before, added]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await store.addStatus("Review", "started");
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect((await names(store)).at(-1)).toBe("Review");
        });
      });

      test("a taken name fails with name-taken, ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          for (const name of ["Done", "done", "IN PROGRESS"]) {
            const error = await rejectionOf(store.addStatus(name, "complete"));
            expect(error.code).toBe("name-taken");
          }
          expect(await names(store)).toHaveLength(5);
        });
      });

      test("an unknown category fails with validation", async () => {
        await withNewStore(factory, async (store) => {
          for (const category of ["someday", "Started", ""]) {
            const error = await rejectionOf(store.addStatus("Review", category));
            expect(error.code).toBe("validation");
            expect(error.details.rule).toBe("status-category");
          }
          expect(await names(store)).toHaveLength(5);
        });
      });

      test("the backlog category is refused, since it holds only Backlog", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.addStatus("Icebox", "backlog"));
          expect([error.code, error.details.rule]).toEqual(["validation", "backlog-category"]);
        });
      });

      test("an empty name is refused", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.addStatus("", "started"));
          expect([error.code, error.details.rule]).toEqual(["validation", "status-name"]);
        });
      });
    });

    describe("renaming", () => {
      test("keeps the id, the category, the position and the flag", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const renamed = await store.renameStatus(idOf(before, "Todo"), "Next");
          expect(renamed).toEqual({ ...before[1], name: "Next" } as StatusRecord);
          expect(await names(store)).toEqual([
            "Backlog",
            "Next",
            "In progress",
            "Done",
            "Won't do",
          ]);
        });
      });

      test("to a name that differs only in case keeps the new spelling", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          expect((await store.renameStatus(id("Todo"), "TODO")).name).toBe("TODO");
        });
      });

      test("to another status's name fails with name-taken, ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const error = await rejectionOf(store.renameStatus(id("Todo"), "done"));
          expect(error.code).toBe("name-taken");
          expect((await names(store))[1]).toBe("Todo");
        });
      });

      test("Backlog is refused", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const error = await rejectionOf(store.renameStatus(id("Backlog"), "Icebox"));
          expect([error.code, error.details.rule]).toEqual(["validation", "fixed-status"]);
          expect((await names(store))[0]).toBe("Backlog");
        });
      });

      test("to an empty name is refused", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const error = await rejectionOf(store.renameStatus(id("Todo"), ""));
          expect([error.code, error.details.rule]).toEqual(["validation", "status-name"]);
        });
      });

      test("a status that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          expect((await rejectionOf(store.renameStatus(999, "Next"))).code).toBe("not-found");
        });
      });
    });

    describe("moving", () => {
      test("before another status renumbers the order from 0", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const after = await store.moveStatus(id("Done"), "before", id("Todo"));
          expect(after.map((s) => [s.name, s.position])).toEqual([
            ["Backlog", 0],
            ["Done", 1],
            ["Todo", 2],
            ["In progress", 3],
            ["Won't do", 4],
          ]);
          expect(await store.listStatuses()).toEqual(after);
        });
      });

      test("after another status", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          await store.moveStatus(id("Todo"), "after", id("Won't do"));
          expect(await names(store)).toEqual([
            "Backlog",
            "In progress",
            "Done",
            "Won't do",
            "Todo",
          ]);
        });
      });

      test("Backlog can move", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          await store.moveStatus(id("Backlog"), "after", id("Done"));
          expect(await names(store)).toEqual([
            "Todo",
            "In progress",
            "Done",
            "Backlog",
            "Won't do",
          ]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const [project, order] = await withNewStore(factory, async (store, project) => {
          const id = await idsIn(store);
          return [project, await store.moveStatus(id("Done"), "before", id("Todo"))] as const;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await store.listStatuses()).toEqual(order);
        });
      });

      test("against itself or a missing status is refused and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const todo = idOf(before, "Todo");
          const self = await rejectionOf(store.moveStatus(todo, "before", todo));
          expect([self.code, self.details.rule]).toEqual(["validation", "same-status"]);
          const missing = await rejectionOf(store.moveStatus(todo, "after", 999));
          expect([missing.code, missing.details.rule]).toEqual(["validation", "unknown-status"]);
          expect((await rejectionOf(store.moveStatus(999, "after", todo))).code).toBe("not-found");
          expect(await store.listStatuses()).toEqual(before);
        });
      });
    });

    describe("the starting status", () => {
      test("after setting it to Done, Done is the only status with the flag", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const set = await store.setStartingStatus(id("Done"));
          expect([set.name, set.isStarting]).toEqual(["Done", true]);
          const starting = (await store.listStatuses()).filter((s) => s.isStarting);
          expect(starting.map((s) => s.name)).toEqual(["Done"]);
        });
      });

      test("setting the status that has it keeps it", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          await store.setStartingStatus(id("Todo"));
          const starting = (await store.listStatuses()).filter((s) => s.isStarting);
          expect(starting.map((s) => s.name)).toEqual(["Todo"]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          const id = await idsIn(store);
          await store.setStartingStatus(id("Done"));
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          const starting = (await store.listStatuses()).filter((s) => s.isStarting);
          expect(starting.map((s) => s.name)).toEqual(["Done"]);
        });
      });

      test("a status that does not exist is refused and Todo keeps the flag", async () => {
        await withNewStore(factory, async (store) => {
          expect((await rejectionOf(store.setStartingStatus(999))).code).toBe("not-found");
          const starting = (await store.listStatuses()).filter((s) => s.isStarting);
          expect(starting.map((s) => s.name)).toEqual(["Todo"]);
        });
      });
    });

    describe("removing", () => {
      test("deletes the status, renumbers the rest and moves its tickets to Backlog", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const removal = await store.removeStatus(idOf(before, "In progress"));
          expect(removal).toEqual({
            removed: before[2] as StatusRecord,
            movedTo: before[0] as StatusRecord,
            movedTicketIds: [],
          });
          const after = await store.listStatuses();
          expect(after.map((s) => [s.name, s.position])).toEqual([
            ["Backlog", 0],
            ["Todo", 1],
            ["Done", 2],
            ["Won't do", 3],
          ]);
        });
      });

      test("moves its tickets to the status the caller names", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const removal = await store.removeStatus(id("In progress"), id("Todo"));
          expect(removal.movedTo.name).toBe("Todo");
        });
      });

      test("lasts when the project is opened again, and the id is not given again", async () => {
        const [project, removed] = await withNewStore(factory, async (store, project) => {
          const id = await idsIn(store);
          await store.removeStatus(id("In progress"));
          return [project, id("In progress")] as const;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await names(store)).toEqual(["Backlog", "Todo", "Done", "Won't do"]);
          expect((await store.addStatus("In progress", "started")).id).not.toBe(removed);
        });
      });

      test("Backlog is refused", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          for (const moveTo of [undefined, id("Todo")]) {
            const error = await rejectionOf(store.removeStatus(id("Backlog"), moveTo));
            expect([error.code, error.details.rule]).toEqual(["validation", "fixed-status"]);
          }
          expect(await names(store)).toHaveLength(5);
        });
      });

      test("the starting status is refused until another one is set", async () => {
        await withNewStore(factory, async (store) => {
          const id = await idsIn(store);
          const error = await rejectionOf(store.removeStatus(id("Todo")));
          expect([error.code, error.details.rule]).toEqual(["validation", "starting-status"]);
          expect(await names(store)).toContain("Todo");
          await store.setStartingStatus(id("Done"));
          expect((await store.removeStatus(id("Todo"))).removed.name).toBe("Todo");
          expect(await names(store)).not.toContain("Todo");
        });
      });

      test("a move target that is missing, or is the status itself, is refused", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const done = idOf(before, "Done");
          const missing = await rejectionOf(store.removeStatus(done, 999));
          expect([missing.code, missing.details.rule]).toEqual(["validation", "unknown-status"]);
          const self = await rejectionOf(store.removeStatus(done, done));
          expect([self.code, self.details.rule]).toEqual(["validation", "same-status"]);
          expect(await store.listStatuses()).toEqual(before);
        });
      });

      test("a status that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          expect((await rejectionOf(store.removeStatus(999))).code).toBe("not-found");
        });
      });
    });
  });
}
