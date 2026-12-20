import { describe, expect, test } from "bun:test";
import { LANE_KINDS } from "../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../src/core/plan/layout.ts";
import { createMilestone, deleteMilestone, updateMilestone } from "../../src/service/milestones.ts";
import { createPlan, deletePlan, getPlan, listPlans, updatePlan } from "../../src/service/plans.ts";
import { renameTag } from "../../src/service/tags.ts";
import { createTicket, deleteTicket, updateTicket } from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the plan service", () => {
  test("creates, updates, renames and deletes by id", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      await createTicket(project, { title: "First", milestone: "Alpha" });
      await createTicket(project, { title: "Second", assignee: "ada" });
      const created = await createPlan(project, {
        name: "Launch",
        filter: 'milestone = "alpha"',
      });
      expect(created).toMatchObject({ name: "Launch", lanes: "none", tickets: 1, complete: 0 });

      const { plan: updated } = await updatePlan(
        project,
        created.id,
        { lanes: "assignee", filter: 'milestone = "alpha" or id = 2' },
        created.etag,
      );
      expect(updated).toMatchObject({
        lanes: "assignee",
        filter: 'milestone = "alpha" or id = 2',
        tickets: 2,
      });
      const stale = await rejectionOf(
        updatePlan(project, created.id, { lanes: "none" }, created.etag),
      );
      expect(stale.code).toBe("conflict");

      const renamed = await updatePlan(project, created.id, { name: "Ship" }, updated.etag);
      expect(renamed).toEqual({
        plan: { ...updated, name: "Ship", etag: renamed.plan.etag },
        previousName: "Launch",
      });
      expect(await listPlans(project)).toEqual([renamed.plan]);
      expect(await deletePlan(project, created.id)).toEqual({ deleted: renamed.plan });
      expect(await listPlans(project)).toEqual([]);
    });
  });

  test("get gives what the layout reads", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      await createTicket(project, { title: "Outside", assignee: "bob" });
      await createTicket(project, { title: "In", milestone: "Alpha", dependsOn: [1] });
      const created = await createPlan(project, {
        name: "P",
        lanes: "assignee",
        filter: 'milestone = "Alpha"',
      });
      const { plan, tickets, outside } = await getPlan(project, created.id);
      const graph = layoutPlan({ tickets, outside, lanes: LANE_KINDS[plan.lanes] });
      expect(graph.layout).toEqual({
        lanes: [
          { key: "assignee:bob", name: "bob" },
          { key: "assignee", name: null },
        ],
        steps: 2,
        nodes: [
          { ticket: 1, lane: 0, step: 0, slot: 0, readiness: "ready", outside: true },
          { ticket: 2, lane: 1, step: 1, slot: 0, readiness: "blocked", outside: false },
        ],
        problems: [],
      });
    });
  });

  test("milestone and tag renames list the plans whose filters they rewrote", async () => {
    await withProject(async (project) => {
      const alpha = await createMilestone(project, "Alpha");
      await createTicket(project, { title: "T", milestone: "Alpha", tags: ["ui"] });
      await createPlan(project, { name: "By id", filter: "id = 1" });
      await createPlan(project, { name: "By milestone", filter: 'milestone != "Alpha"' });
      await createPlan(project, { name: "By tag", filter: 'tag = "UI"' });
      await updateTicket(project, 1, { status: "Done" });
      const rename = await updateMilestone(project, alpha.id, { name: "Beta" });
      expect(rename.changedPlanIds).toEqual([2]);
      expect((await renameTag(project, "ui", "front")).changedPlanIds).toEqual([3]);
      await deleteMilestone(project, alpha.id);
      await deleteTicket(project, 1);
      expect((await listPlans(project)).map((p) => [p.name, p.filter, p.missing])).toEqual([
        ["By id", "id = 1", [{ field: "id", value: 1 }]],
        ["By milestone", 'milestone != "Beta"', [{ field: "milestone", value: "Beta" }]],
        ["By tag", 'tag = "front"', []],
      ]);
    });
  });
});
