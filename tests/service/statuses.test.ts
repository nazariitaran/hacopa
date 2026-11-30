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
import { withProject } from "./project.ts";

async function names(project: ProjectHandle): Promise<string[]> {
  return (await listStatuses(project)).map((s) => s.name);
}

describe("the status service", () => {
  test("lists a new project's statuses with their categories, To do starting", async () => {
    await withProject(async (project) => {
      const statuses = await listStatuses(project);
      expect(statuses.map((s) => [s.name, s.category, s.isStarting])).toEqual([
        ["Backlog", "backlog", false],
        ["To do", "unstarted", true],
        ["In progress", "started", false],
        ["Done", "complete", false],
      ]);
    });
  });

  test("adds, renames, moves, sets the starting status and removes, by name ignoring case", async () => {
    await withProject(async (project) => {
      expect((await addStatus(project, "Review", "started")).position).toBe(4);
      expect((await renameStatus(project, "in PROGRESS", "Doing")).name).toBe("Doing");
      await moveStatus(project, "review", "after", "DOING");
      expect(await names(project)).toEqual(["Backlog", "To do", "Doing", "Review", "Done"]);
      expect((await setStartingStatus(project, "done")).name).toBe("Done");
      expect((await removeStatus(project, "TO DO", "doing")).movedTo.name).toBe("Doing");
      expect((await removeStatus(project, "review")).movedTo.name).toBe("Backlog");
      expect(await names(project)).toEqual(["Backlog", "Doing", "Done"]);
    });
  });
});
