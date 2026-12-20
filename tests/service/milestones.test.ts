import { describe, expect, test } from "bun:test";
import {
  createMilestone,
  deleteMilestone,
  getMilestone,
  listMilestones,
  moveMilestone,
  updateMilestone,
} from "../../src/service/milestones.ts";
import { createTicket, getTicket, updateTicket } from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the milestone service", () => {
  test("creates, dates, moves, renames and deletes by id, editing the tickets now", async () => {
    await withProject(async (project) => {
      const alpha = await createMilestone(project, "Alpha");
      const beta = await createMilestone(project, "Beta", "2026-12-01");
      const loaded = await createTicket(project, { title: "First", milestone: "alpha" });
      await createTicket(project, { title: "Second", milestone: "BETA", status: "Done" });
      expect(
        (await updateMilestone(project, alpha.id, { date: "2026-06-30" })).milestone.date,
      ).toBe("2026-06-30");
      expect((await moveMilestone(project, beta.id, "before", "alpha")).map((m) => m.name)).toEqual(
        ["Beta", "Alpha"],
      );
      expect(await getMilestone(project, beta.id)).toMatchObject({ tickets: 1, complete: 1 });

      const before = Date.now();
      const rename = await updateMilestone(project, alpha.id, { name: "First release" });
      expect([rename.previousName, rename.changedTicketIds]).toEqual(["Alpha", [1]]);
      const renamed = await getTicket(project, 1);
      expect(renamed.milestone).toBe("First release");
      expect(Date.parse(renamed.updated)).toBeGreaterThanOrEqual(before);
      const stale = await rejectionOf(updateTicket(project, 1, { title: "x" }, loaded.etag));
      expect(stale.code).toBe("conflict");

      const deletion = await deleteMilestone(project, alpha.id);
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
      const dated = (await updateMilestone(project, loaded.id, { date: "2026-06-30" }, loaded.etag))
        .milestone;
      for (const write of [
        updateMilestone(project, loaded.id, { name: "Next" }, loaded.etag),
        updateMilestone(project, loaded.id, { date: null }, loaded.etag).then(
          (update) => update.milestone,
        ),
        updateMilestone(project, loaded.id, { name: "Alpha", date: "2026-06-30" }, loaded.etag),
      ]) {
        expect((await rejectionOf(write)).code).toBe("conflict");
      }
      const update = await updateMilestone(
        project,
        loaded.id,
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
});
