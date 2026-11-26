import { describe, expect, test } from "bun:test";
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  moveMilestone,
  renameMilestone,
  setMilestoneDate,
  updateMilestone,
} from "../../src/service/milestones.ts";
import { createTicket, getTicket, updateTicket } from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the milestone service", () => {
  test("creates, dates, moves, renames and deletes by name ignoring case, editing the tickets now", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      await createMilestone(project, "Beta", "2026-12-01");
      const loaded = await createTicket(project, { title: "First", milestone: "alpha" });
      await createTicket(project, { title: "Second", milestone: "BETA", status: "Done" });
      expect((await setMilestoneDate(project, "ALPHA", "2026-06-30")).date).toBe("2026-06-30");
      expect((await moveMilestone(project, "beta", "before", "alpha")).map((m) => m.name)).toEqual([
        "Beta",
        "Alpha",
      ]);
      expect(await getMilestone(project, "beta")).toMatchObject({ tickets: 1, complete: 1 });

      const before = Date.now();
      const rename = await renameMilestone(project, "alpha", "First release");
      expect([rename.previousName, rename.changedTicketIds]).toEqual(["Alpha", [1]]);
      const renamed = await getTicket(project, 1);
      expect(renamed.milestone).toBe("First release");
      expect(Date.parse(renamed.updated)).toBeGreaterThanOrEqual(before);
      const stale = await rejectionOf(updateTicket(project, 1, { title: "x" }, loaded.etag));
      expect(stale.code).toBe("conflict");

      const deletion = await deleteMilestone(project, "FIRST RELEASE");
      expect(deletion.changedTicketIds).toEqual([1]);
      expect((await getTicket(project, 1)).milestone).toBeNull();
      expect((await listMilestones(project)).map((m) => [m.name, m.position])).toEqual([
        ["Beta", 0],
      ]);
    });
  });

  test("checks the etag on a rename, a date change and an update of both", async () => {
    await withProject(async (project) => {
      const loaded = await createMilestone(project, "Alpha");
      await createTicket(project, { title: "First", milestone: "Alpha" });
      const dated = await setMilestoneDate(project, "alpha", "2026-06-30", loaded.etag);
      for (const write of [
        renameMilestone(project, "Alpha", "Next", loaded.etag),
        setMilestoneDate(project, "Alpha", null, loaded.etag),
        updateMilestone(project, "Alpha", { name: "Alpha", date: "2026-06-30" }, loaded.etag),
      ]) {
        expect((await rejectionOf(write)).code).toBe("conflict");
      }
      const update = await updateMilestone(
        project,
        "ALPHA",
        { name: "Launch", date: null },
        dated.etag,
      );
      expect(update).toMatchObject({
        milestone: { name: "Launch", date: null },
        previousName: "Alpha",
        changedTicketIds: [1],
      });
    });
  });

  test("passes the store's errors on", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      expect((await rejectionOf(createMilestone(project, "ALPHA"))).code).toBe("name-taken");
      expect((await rejectionOf(getMilestone(project, "nope"))).code).toBe("not-found");
      expect((await rejectionOf(createMilestone(project, " "))).details).toEqual({
        rule: "milestone-name",
      });
      expect((await rejectionOf(setMilestoneDate(project, "Alpha", "2026-02-30"))).details).toEqual(
        { rule: "milestone-date" },
      );
      expect(
        (await rejectionOf(createTicket(project, { title: "T", milestone: "Beta" }))).details,
      ).toEqual({ rule: "unknown-milestone", name: "Beta", milestones: ["Alpha"] });
    });
  });

  test("the results are plain JSON with camelCase fields", async () => {
    await withProject(async (project) => {
      const milestone = await createMilestone(project, "Alpha");
      expect(JSON.parse(JSON.stringify(milestone))).toEqual(milestone);
      await createTicket(project, { title: "T", milestone: "Alpha" });
      const rename = await renameMilestone(project, "Alpha", "Beta");
      expect(Object.keys(rename)).toEqual([
        "milestone",
        "previousName",
        "changedTicketIds",
        "changedPlanIds",
      ]);
      const deletion = await deleteMilestone(project, "Beta");
      expect(Object.keys(deletion)).toEqual(["deleted", "changedTicketIds", "changedPlanIds"]);
      expect(JSON.parse(JSON.stringify(deletion))).toEqual(deletion);
    });
  });
});
