import { describe, expect, test } from "bun:test";
import type { ProjectHandle } from "../../src/service/handle.ts";
import {
  addStatus,
  listStatuses,
  moveStatus,
  removeStatus,
  renameStatus,
  setStartingStatus,
} from "../../src/service/statuses.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

async function names(project: ProjectHandle): Promise<string[]> {
  return (await listStatuses(project)).map((s) => s.name);
}

describe("the status service", () => {
  test("lists a new project's statuses with their categories, Todo starting", async () => {
    await withProject(async (project) => {
      const statuses = await listStatuses(project);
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
    await withProject(async (project) => {
      expect((await addStatus(project, "Review", "started")).position).toBe(5);
      expect((await renameStatus(project, "in PROGRESS", "Doing")).name).toBe("Doing");
      await moveStatus(project, "review", "after", "DOING");
      expect(await names(project)).toEqual([
        "Backlog",
        "Todo",
        "Doing",
        "Review",
        "Done",
        "Won't do",
      ]);
      expect((await setStartingStatus(project, "done")).name).toBe("Done");
      expect((await removeStatus(project, "TODO", "doing")).movedTo.name).toBe("Doing");
      expect((await removeStatus(project, "review")).movedTo.name).toBe("Backlog");
      expect(await names(project)).toEqual(["Backlog", "Doing", "Done", "Won't do"]);
    });
  });

  test("passes the store's errors on", async () => {
    await withProject(async (project) => {
      expect((await rejectionOf(addStatus(project, "review", "someday"))).code).toBe("validation");
      expect((await rejectionOf(renameStatus(project, "Review", "Next"))).code).toBe("not-found");
    });
  });

  test("the results are plain JSON with camelCase fields", async () => {
    await withProject(async (project) => {
      const statuses = await listStatuses(project);
      expect(JSON.parse(JSON.stringify(statuses))).toEqual(statuses);
      expect(Object.keys(statuses[0] ?? {})).toEqual([
        "id",
        "name",
        "category",
        "position",
        "isStarting",
        "isFixed",
      ]);
      const removal = await removeStatus(project, "Won't do", "Done");
      expect(JSON.parse(JSON.stringify(removal))).toEqual(removal);
      expect(Object.keys(removal)).toEqual(["removed", "movedTo", "movedTicketIds"]);
    });
  });
});
