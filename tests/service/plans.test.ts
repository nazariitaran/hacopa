import { describe, expect, test } from "bun:test";
import { LANE_KINDS } from "../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../src/core/plan/layout.ts";
import { createMilestone, deleteMilestone, renameMilestone } from "../../src/service/milestones.ts";
import {
  createPlan,
  deletePlan,
  getPlan,
  listPlans,
  renamePlan,
  updatePlan,
} from "../../src/service/plans.ts";
import { createTicket, deleteTicket, updateTicket } from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the plan service", () => {
  test("creates, updates, renames and deletes by name ignoring case", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      await createTicket(project, { title: "First", milestone: "Alpha" });
      await createTicket(project, { title: "Second", assignee: "ada" });
      const created = await createPlan(project, {
        name: "Launch",
        include: { milestones: ["alpha"] },
      });
      expect(created).toMatchObject({ name: "Launch", lanes: "none", tickets: 1, complete: 0 });

      const updated = await updatePlan(
        project,
        "LAUNCH",
        { lanes: "assignee", include: { tickets: [2] } },
        created.etag,
      );
      expect(updated).toMatchObject({
        lanes: "assignee",
        include: { tickets: [2], milestones: ["Alpha"] },
        tickets: 2,
      });
      const stale = await rejectionOf(
        updatePlan(project, "Launch", { lanes: "none" }, created.etag),
      );
      expect(stale.code).toBe("conflict");

      const renamed = await renamePlan(project, "launch", "Ship", updated.etag);
      expect(renamed).toEqual({
        plan: { ...updated, name: "Ship", etag: renamed.plan.etag },
        previousName: "Launch",
      });
      expect(await listPlans(project)).toEqual([renamed.plan]);
      expect(await deletePlan(project, "SHIP")).toEqual({ deleted: renamed.plan });
      expect(await listPlans(project)).toEqual([]);
    });
  });

  test("get gives what the layout reads", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      await createTicket(project, { title: "Outside", assignee: "bob" });
      await createTicket(project, { title: "In", milestone: "Alpha", dependsOn: [1] });
      await createPlan(project, {
        name: "P",
        lanes: "assignee",
        include: { milestones: ["Alpha"] },
      });
      const { plan, tickets, outside } = await getPlan(project, "p");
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

  test("ticket and milestone writes list the plans they changed", async () => {
    await withProject(async (project) => {
      await createMilestone(project, "Alpha");
      await createTicket(project, { title: "T", milestone: "Alpha" });
      await createPlan(project, { name: "By id", include: { tickets: [1] } });
      await createPlan(project, { name: "By milestone", exclude: { milestones: ["Alpha"] } });
      await updateTicket(project, 1, { status: "Done" });
      expect((await renameMilestone(project, "Alpha", "Beta")).changedPlanIds).toEqual([2]);
      expect((await deleteMilestone(project, "Beta")).changedPlanIds).toEqual([2]);
      expect((await deleteTicket(project, 1)).changedPlanIds).toEqual([1]);
    });
  });

  test("the records are plain JSON in the order the CLI prints", async () => {
    await withProject(async (project) => {
      const created = await createPlan(project, { name: "P" });
      expect(JSON.parse(JSON.stringify(created))).toEqual(created);
      expect(Object.keys(created)).toEqual([
        "id",
        "name",
        "description",
        "lanes",
        "include",
        "exclude",
        "tickets",
        "complete",
        "etag",
      ]);
      expect(Object.keys(created.include)).toEqual(["tickets", "milestones"]);
      const renamed = await renamePlan(project, "P", "Q");
      expect(Object.keys(renamed)).toEqual(["plan", "previousName"]);
      const deletion = await deletePlan(project, "Q");
      expect(Object.keys(deletion)).toEqual(["deleted"]);
      expect(JSON.parse(JSON.stringify(deletion))).toEqual(deletion);
    });
  });
});
