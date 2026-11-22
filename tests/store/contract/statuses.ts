import { describe, expect, test } from "bun:test";
import type { ErrorCode, ErrorDetails } from "../../../src/core/errors.ts";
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

const NAMES = NEW_PROJECT_STATUSES.map((s) => s.name);

const NOW = Date.UTC(2026, 10, 22);

const BAD_NAMES = ["", "   ", "\t", "Two\nlines", "Tab\there", "Esc\u001b[31m", "Del\u007f"];

async function names(store: Store): Promise<string[]> {
  return (await store.listStatuses()).map((s) => s.name);
}

async function starting(store: Store): Promise<string[]> {
  return (await store.listStatuses()).filter((s) => s.isStarting).map((s) => s.name);
}

function withoutIds(statuses: readonly StatusRecord[]): Omit<StatusRecord, "id">[] {
  return statuses.map(({ id: _, ...rest }) => rest);
}

type Refusal = [ErrorCode, ErrorDetails];

const notFound = (name: string): Refusal => ["not-found", { name, statuses: NAMES }];
const unknown = (name: string): Refusal => [
  "validation",
  { rule: "unknown-status", name, statuses: NAMES },
];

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
          expect(await names(store)).toEqual(NAMES);
        });
      });

      test("names are compared ignoring the case of letters outside ASCII", async () => {
        await withNewStore(factory, async (store) => {
          await store.addStatus("Überprüfung", "started");
          const taken = await rejectionOf(store.addStatus("ÜBERPRÜFUNG", "started"));
          expect(taken.code).toBe("name-taken");
          expect((await store.renameStatus("überprüfung", "Prüfung")).name).toBe("Prüfung");
          expect((await store.setStartingStatus("PRÜFUNG")).name).toBe("Prüfung");
        });
      });

      test("an unknown category fails with validation and lists the categories a new status may have", async () => {
        await withNewStore(factory, async (store) => {
          for (const category of ["someday", "Started", ""]) {
            const error = await rejectionOf(store.addStatus("Review", category));
            expect([error.code, error.details]).toEqual([
              "validation",
              {
                rule: "status-category",
                category,
                categories: ["unstarted", "started", "complete"],
              },
            ]);
          }
          expect(await names(store)).toEqual(NAMES);
        });
      });

      test("the backlog category is refused, since it holds only Backlog", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.addStatus("Icebox", "backlog"));
          expect([error.code, error.details.rule]).toEqual(["validation", "backlog-category"]);
        });
      });

      test("a blank name, or one with a control character, is refused", async () => {
        await withNewStore(factory, async (store) => {
          for (const name of BAD_NAMES) {
            const error = await rejectionOf(store.addStatus(name, "started"));
            expect([name, error.code, error.details]).toEqual([
              name,
              "validation",
              { rule: "status-name" },
            ]);
          }
          expect(await names(store)).toEqual(NAMES);
        });
      });
    });

    describe("renaming", () => {
      test("keeps the id, the category, the position and the flag", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const renamed = await store.renameStatus("Todo", "Next");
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

      test("finds the status by name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          expect((await store.renameStatus("in PROGRESS", "Doing")).name).toBe("Doing");
        });
      });

      test("to a name that differs only in case keeps the new spelling", async () => {
        await withNewStore(factory, async (store) => {
          expect((await store.renameStatus("Todo", "TODO")).name).toBe("TODO");
        });
      });

      test("to another status's name fails with name-taken, ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.renameStatus("Todo", "done"));
          expect(error.code).toBe("name-taken");
          expect(await names(store)).toEqual(NAMES);
        });
      });

      test("Backlog is refused", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.renameStatus("Backlog", "Icebox"));
          expect([error.code, error.details.rule]).toEqual(["validation", "fixed-status"]);
          expect(await names(store)).toEqual(NAMES);
        });
      });

      test("to a blank name, or one with a control character, is refused", async () => {
        await withNewStore(factory, async (store) => {
          for (const name of BAD_NAMES) {
            const error = await rejectionOf(store.renameStatus("Todo", name));
            expect([name, error.code, error.details]).toEqual([
              name,
              "validation",
              { rule: "status-name" },
            ]);
          }
          expect(await names(store)).toEqual(NAMES);
        });
      });

      test("a status that does not exist is not found, and the error lists the names", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.renameStatus("Review", "Next"));
          expect([error.code, error.details]).toEqual(notFound("Review"));
        });
      });
    });

    describe("moving", () => {
      test("before another status renumbers the order from 0", async () => {
        await withNewStore(factory, async (store) => {
          const after = await store.moveStatus("Done", "before", "Todo");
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

      test("after another status, finding both by name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          await store.moveStatus("todo", "after", "WON'T DO");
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
          await store.moveStatus("Backlog", "after", "Done");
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
          return [project, await store.moveStatus("Done", "before", "Todo")] as const;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await store.listStatuses()).toEqual(order);
        });
      });

      test("against itself or a missing status is refused and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const self = await rejectionOf(store.moveStatus("Todo", "before", "todo"));
          expect([self.code, self.details.rule]).toEqual(["validation", "same-status"]);
          const missing = await rejectionOf(store.moveStatus("Todo", "after", "Review"));
          expect([missing.code, missing.details]).toEqual(unknown("Review"));
          const gone = await rejectionOf(store.moveStatus("Review", "after", "Todo"));
          expect([gone.code, gone.details]).toEqual(notFound("Review"));
          expect(await store.listStatuses()).toEqual(before);
        });
      });
    });

    describe("the starting status", () => {
      test("after setting it to Done, Done is the only status with the flag", async () => {
        await withNewStore(factory, async (store) => {
          const set = await store.setStartingStatus("done");
          expect([set.name, set.isStarting]).toEqual(["Done", true]);
          expect(await starting(store)).toEqual(["Done"]);
        });
      });

      test("setting the status that has it keeps it", async () => {
        await withNewStore(factory, async (store) => {
          await store.setStartingStatus("Todo");
          expect(await starting(store)).toEqual(["Todo"]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await store.setStartingStatus("Done");
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await starting(store)).toEqual(["Done"]);
        });
      });

      test("a status that does not exist is refused and Todo keeps the flag", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.setStartingStatus("Review"));
          expect([error.code, error.details]).toEqual(notFound("Review"));
          expect(await starting(store)).toEqual(["Todo"]);
        });
      });
    });

    describe("removing", () => {
      test("deletes the status, renumbers the rest and moves its tickets to Backlog", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const removal = await store.removeStatus("In progress", NOW);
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

      test("moves its tickets to the status the caller names, ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          const removal = await store.removeStatus("in progress", NOW, "TODO");
          expect([removal.removed.name, removal.movedTo.name]).toEqual(["In progress", "Todo"]);
        });
      });

      test("lasts when the project is opened again, and the id is not given again", async () => {
        const [project, removed] = await withNewStore(factory, async (store, project) => {
          return [project, (await store.removeStatus("In progress", NOW)).removed.id] as const;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await names(store)).toEqual(["Backlog", "Todo", "Done", "Won't do"]);
          expect((await store.addStatus("In progress", "started")).id).not.toBe(removed);
        });
      });

      test("Backlog is refused", async () => {
        await withNewStore(factory, async (store) => {
          for (const moveTo of [undefined, "Todo"]) {
            const error = await rejectionOf(store.removeStatus("Backlog", NOW, moveTo));
            expect([error.code, error.details.rule]).toEqual(["validation", "fixed-status"]);
          }
          expect(await names(store)).toEqual(NAMES);
        });
      });

      test("the starting status is refused until another one is set", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.removeStatus("Todo", NOW));
          expect([error.code, error.details.rule]).toEqual(["validation", "starting-status"]);
          expect(await names(store)).toEqual(NAMES);
          await store.setStartingStatus("Done");
          expect((await store.removeStatus("Todo", NOW)).removed.name).toBe("Todo");
          expect(await names(store)).not.toContain("Todo");
        });
      });

      test("a move target that is missing, or is the status itself, is refused", async () => {
        await withNewStore(factory, async (store) => {
          const before = await store.listStatuses();
          const missing = await rejectionOf(store.removeStatus("Done", NOW, "Review"));
          expect([missing.code, missing.details]).toEqual(unknown("Review"));
          const self = await rejectionOf(store.removeStatus("Done", NOW, "DONE"));
          expect([self.code, self.details.rule]).toEqual(["validation", "same-status"]);
          expect(await store.listStatuses()).toEqual(before);
        });
      });

      test("a status that does not exist is not found, even when the target is missing too", async () => {
        await withNewStore(factory, async (store) => {
          for (const moveTo of [undefined, "Later"]) {
            const error = await rejectionOf(store.removeStatus("Review", NOW, moveTo));
            expect([error.code, error.details]).toEqual(notFound("Review"));
          }
        });
      });
    });
  });
}
