import { afterEach, describe, expect, test } from "bun:test";
import type { PlanRecord } from "../../../src/core/entities/plan.ts";
import { type ErrorDetails, HacopaError } from "../../../src/core/errors.ts";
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

const PLAN = {
  id: 1,
  name: "Launch",
  description: null,
  lanes: "none",
  filter: 'milestone = "Alpha" or id in (4, 12)',
  missing: [],
  tickets: 0,
  complete: 0,
  etag: "AAAAAA",
} as PlanRecord;

describe("the form's values", () => {
  test("show a plan's filter as written, and a blank one for a new plan and a plan with none", () => {
    expect(planFields(PLAN)).toEqual({
      name: "Launch",
      description: "",
      lanes: "none",
      filter: 'milestone = "Alpha" or id in (4, 12)',
    });
    const blank: PlanFields = { name: "", description: "", lanes: "none", filter: "" };
    expect(planFields(undefined)).toEqual(blank);
    expect(planFields({ ...PLAN, name: "", filter: null })).toEqual(blank);
  });

  test("give a new plan its filter as typed, and a blank one as none", () => {
    const fields: PlanFields = {
      name: "New",
      description: "Why\n",
      lanes: "assignee",
      filter: 'tag = "ui"',
    };
    expect(newPlanOf(fields)).toEqual({
      name: "New",
      description: "Why\n",
      lanes: "assignee",
      filter: 'tag = "ui"',
    });
    expect(newPlanOf({ ...fields, filter: "  \n " }).filter).toBeNull();
  });

  test("change only what differs", () => {
    const fields = planFields(PLAN);
    expect(planChangeOf(PLAN, fields)).toEqual({});
    expect(planChangeOf(PLAN, { ...fields, lanes: "assignee", filter: "id = 5" })).toEqual({
      lanes: "assignee",
      filter: "id = 5",
    });
    expect(planChangeOf(PLAN, { ...fields, filter: " " })).toEqual({ filter: null });
    expect(planChangeOf({ ...PLAN, filter: null }, { ...fields, filter: "" })).toEqual({});
    expect(planChangeOf(PLAN, { ...fields, description: "Why" })).toEqual({
      description: "Why",
    });
    const described = { ...PLAN, description: "Why" };
    expect(planChangeOf(described, { ...fields, description: "Why" })).toEqual({});
    expect(planChangeOf(described, { ...fields, description: "" })).toEqual({
      description: null,
    });
  });

  test("a refusal goes under the field it is about", () => {
    const refused = (code: string, details: ErrorDetails) =>
      refusedPlanField(new HacopaError(code as "validation", "no", details));
    expect(refused("name-taken", {})).toBe("name");
    expect(refused("validation", { rule: "plan-name" })).toBe("name");
    expect(refused("validation", { rule: "plan-filter", line: 1, column: 3 })).toBe("filter");
    expect(
      refused("validation", { rule: "plan-filter", line: 1, column: 1, field: "id", value: 9 }),
    ).toBe("filter");
    expect(refused("validation", { rule: "plan-lanes" })).toBeUndefined();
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
    await createPlan(loaded.handle, { name: "Launch", filter: 'milestone = "Alpha"' });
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

  test("follow a ticket write and a milestone rename", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1, two = -1] = loaded.ids;
    await app.actions.changeTicketStatus(one, "Done");
    expect(held(loaded).map((plan) => plan.complete)).toEqual([1, 1]);
    await app.actions.updateTicket(two, { milestone: "Alpha" });
    expect(held(loaded).map((plan) => plan.tickets)).toEqual([2, 2]);

    const alpha = app.getState().project?.milestones[0];
    await app.actions.editMilestone(alpha?.id ?? -1, { name: "First" }, alpha?.etag ?? "");
    expect(held(loaded)[1]?.filter).toBe('milestone = "First"');
    expect(held(loaded)[1]?.tickets).toBe(2);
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

  test("keep their filter and name what it lacks when a ticket or a milestone is deleted", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1] = loaded.ids;
    await createPlan(loaded.handle, { name: "Picked", filter: `id = ${one}` });
    await app.actions.refresh();
    await app.actions.deleteTicket(one);
    const picked = held(loaded).find((plan) => plan.name === "Picked");
    expect(picked?.filter).toBe(`id = ${one}`);
    expect(picked?.missing).toEqual([{ field: "id", value: one }]);
    const alpha = app.getState().project?.milestones[0];
    await app.actions.deleteMilestone(alpha?.id ?? -1);
    const launch = held(loaded).find((plan) => plan.name === "Launch");
    expect(launch?.filter).toBe('milestone = "Alpha"');
    expect(launch?.missing).toEqual([{ field: "milestone", value: "Alpha" }]);
    expect(await listPlans(loaded.handle)).toEqual([...held(loaded)]);
  });
});
