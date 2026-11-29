import { afterEach, describe, expect, test } from "bun:test";
import { type ErrorDetails, HacopaError } from "../../../src/core/errors.ts";
import type { MilestoneRecord } from "../../../src/core/milestone.ts";
import type { PlanRecord } from "../../../src/core/plan/record.ts";
import { createPlan, listPlans } from "../../../src/service/plans.ts";
import {
  newPlanOf,
  type PlanFields,
  planChangeOf,
  planFields,
  refusedPlanField,
} from "../../../src/tui/state/plans-page.ts";
import { runElsewhere, ticketsProject } from "../tickets/helpers.tsx";
import { closeHandles } from "./helpers.ts";

afterEach(closeHandles);

const MILESTONES = [
  { id: 7, name: "Alpha" },
  { id: 3, name: "Beta" },
  { id: 9, name: "Gamma" },
] as MilestoneRecord[];

const PLAN = {
  id: 1,
  name: "Launch",
  description: null,
  lanes: "none",
  include: { tickets: [12, 4], milestones: ["alpha"] },
  exclude: { tickets: [], milestones: ["Gamma"] },
  tickets: 0,
  complete: 0,
  etag: "AAAAAA",
} as PlanRecord;

describe("the form's values", () => {
  test("show a plan's lists, its milestones by id and ignoring case, and empty lists for a new plan", () => {
    const fields = planFields(PLAN, MILESTONES);
    expect(fields).toEqual({
      name: "Launch",
      description: "",
      lanes: "none",
      includeMilestones: [7],
      excludeMilestones: [9],
      includeTickets: [4, 12],
      excludeTickets: [],
    });
    expect(planFields(undefined, MILESTONES)).toEqual({
      name: "",
      description: "",
      lanes: "none",
      includeMilestones: [],
      excludeMilestones: [],
      includeTickets: [],
      excludeTickets: [],
    });
  });

  test("give a new plan its milestones in milestone order", () => {
    const fields: PlanFields = {
      name: "New",
      description: "Why\n",
      lanes: "assignee",
      includeMilestones: [9, 7],
      excludeMilestones: [3],
      includeTickets: [2],
      excludeTickets: [],
    };
    expect(newPlanOf(fields, MILESTONES)).toEqual({
      name: "New",
      description: "Why\n",
      lanes: "assignee",
      include: { tickets: [2], milestones: ["Alpha", "Gamma"] },
      exclude: { tickets: [], milestones: ["Beta"] },
    });
  });

  test("change only what differs; the same names in another case are no change", () => {
    const fields = planFields(PLAN, MILESTONES);
    expect(planChangeOf(PLAN, fields, MILESTONES)).toEqual({});
    expect(
      planChangeOf(PLAN, { ...fields, lanes: "assignee", excludeTickets: [5] }, MILESTONES),
    ).toEqual({
      lanes: "assignee",
      exclude: { tickets: [5] },
    });
    expect(planChangeOf(PLAN, { ...fields, includeMilestones: [7, 3] }, MILESTONES)).toEqual({
      include: { milestones: ["Alpha", "Beta"] },
    });
    expect(planChangeOf(PLAN, { ...fields, description: "Why" }, MILESTONES)).toEqual({
      description: "Why",
    });
    const described = { ...PLAN, description: "Why" };
    expect(planChangeOf(described, { ...fields, description: "Why" }, MILESTONES)).toEqual({});
    expect(planChangeOf(described, { ...fields, description: "" }, MILESTONES)).toEqual({
      description: null,
    });
  });

  test("a refusal goes under the field it is about", () => {
    const fields: PlanFields = {
      ...planFields(PLAN, MILESTONES),
      includeTickets: [4, 12, 99],
      excludeTickets: [12],
    };
    const refused = (code: string, details: ErrorDetails) =>
      refusedPlanField(new HacopaError(code as "validation", "no", details), fields);
    expect(refused("name-taken", {})).toBe("name");
    expect(refused("validation", { rule: "plan-name" })).toBe("name");
    expect(refused("validation", { rule: "unknown-ticket", id: 99 })).toBe("includeTickets");
    expect(refused("validation", { rule: "unknown-ticket", id: 98 })).toBe("excludeTickets");
    expect(refused("validation", { rule: "plan-overlap", tickets: [12], milestones: [] })).toBe(
      "excludeTickets",
    );
    expect(
      refused("validation", { rule: "plan-overlap", tickets: [], milestones: ["Alpha"] }),
    ).toBe("excludeMilestones");
    expect(refused("validation", { rule: "unknown-milestone" })).toBeUndefined();
  });
});

describe("the state's plans", () => {
  async function project() {
    const loaded = await ticketsProject(
      [
        { title: "One", status: "To do", milestone: "Alpha" },
        { title: "Two", status: "To do" },
      ],
      [],
      ["Alpha", "Beta"],
    );
    await createPlan(loaded.handle, { name: "Launch", include: { milestones: ["Alpha"] } });
    await createPlan(loaded.handle, { name: "All" });
    await loaded.app.actions.refresh();
    return loaded;
  }

  const held = (loaded: Awaited<ReturnType<typeof project>>) =>
    loaded.app.getState().project?.plans ?? [];

  test("are read on open, by name, with their counts", async () => {
    const loaded = await project();
    expect(held(loaded).map((plan) => [plan.name, plan.tickets, plan.complete])).toEqual([
      ["All", 2, 0],
      ["Launch", 1, 0],
    ]);
  });

  test("follow a ticket write, a milestone rename and a milestone move", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1, two = -1] = loaded.ids;
    await app.actions.changeTicketStatus(one, "Done");
    expect(held(loaded).map((plan) => plan.complete)).toEqual([1, 1]);
    await app.actions.updateTicket(two, { milestone: "Alpha" });
    expect(held(loaded).map((plan) => plan.tickets)).toEqual([2, 2]);

    const alpha = app.getState().project?.milestones[0];
    await app.actions.editMilestone(alpha?.id ?? -1, { name: "First" }, alpha?.etag ?? "");
    expect(held(loaded)[1]?.include.milestones).toEqual(["First"]);

    const beta = app.getState().project?.milestones[1];
    await createPlan(loaded.handle, { name: "Both", include: { milestones: ["First", "Beta"] } });
    await app.actions.moveMilestoneBy(beta?.id ?? -1, -1);
    expect(held(loaded).find((plan) => plan.name === "Both")?.include.milestones).toEqual([
      "Beta",
      "First",
    ]);
    expect(await listPlans(loaded.handle)).toEqual([...held(loaded)]);
  });

  test("are read again with the tickets on a status rename", async () => {
    const loaded = await project();
    const [one = -1] = loaded.ids;
    await runElsewhere(loaded, ["ticket", "update", String(one), "--status", "Done"]);
    expect(held(loaded).map((plan) => plan.complete)).toEqual([0, 0]);
    await loaded.app.actions.renameStatus("To do", "Open");
    expect(held(loaded).map((plan) => plan.complete)).toEqual([1, 1]);
    expect(await listPlans(loaded.handle)).toEqual([...held(loaded)]);
  });

  test("lose a deleted ticket and a deleted milestone from their lists", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1] = loaded.ids;
    await createPlan(loaded.handle, { name: "Picked", include: { tickets: [one] } });
    await app.actions.refresh();
    await app.actions.deleteTicket(one);
    expect(held(loaded).find((plan) => plan.name === "Picked")?.include.tickets).toEqual([]);
    const alpha = app.getState().project?.milestones[0];
    await app.actions.deleteMilestone(alpha?.id ?? -1);
    expect(held(loaded).find((plan) => plan.name === "Launch")?.include.milestones).toEqual([]);
    expect(await listPlans(loaded.handle)).toEqual([...held(loaded)]);
  });
});
