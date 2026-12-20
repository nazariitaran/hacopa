import { describe, expect, test } from "bun:test";
import { createMilestone } from "../../src/service/milestones.ts";
import { createPlan } from "../../src/service/plans.ts";
import { loadReferences, type ReferenceNeeds } from "../../src/service/references.ts";
import { listStatuses } from "../../src/service/statuses.ts";
import { createTicket, getTicket, listTickets } from "../../src/service/tickets.ts";
import { withProject } from "./project.ts";

const NOTHING: ReferenceNeeds = {
  needsTickets: false,
  needsStatuses: false,
  needsMilestones: false,
  needsPlans: false,
  ticketIds: new Set(),
};

describe("the records a text refers to", () => {
  test("nothing needed loads nothing", async () => {
    await withProject(async (project) => {
      expect(await loadReferences(project, NOTHING)).toEqual({});
    });
  });

  test("each kind is there only when it is needed", async () => {
    await withProject(async (project) => {
      const milestone = await createMilestone(project, "Beta");
      const plan = await createPlan(project, { name: "Ship" });
      const statuses = await listStatuses(project);
      const load = (needs: Partial<ReferenceNeeds>) =>
        loadReferences(project, { ...NOTHING, ...needs });
      expect(await load({ needsStatuses: true })).toEqual({ statuses });
      expect(await load({ needsMilestones: true })).toEqual({ milestones: [milestone] });
      expect(await load({ needsPlans: true })).toEqual({ plans: [plan] });
    });
  });

  test("every ticket replaces the lookup by id", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "First" });
      await createTicket(project, { title: "Second" });
      const needs = { ...NOTHING, needsTickets: true, ticketIds: new Set([1]) };
      expect(await loadReferences(project, needs)).toEqual({ tickets: await listTickets(project) });
    });
  });

  test("up to 20 ids are looked up one by one, and an id no ticket has is skipped", async () => {
    await withProject(async (project) => {
      for (let n = 1; n <= 22; n++) await createTicket(project, { title: `Ticket ${n}` });
      const asked = [...Array(19).keys()].map((n) => n + 1);
      const few = await loadReferences(project, { ...NOTHING, ticketIds: new Set([...asked, 99]) });
      expect([...(few.ticketsById?.keys() ?? [])]).toEqual(asked);
      expect(few.ticketsById?.get(3)).toEqual(await getTicket(project, 3));

      const many = await loadReferences(project, {
        ...NOTHING,
        ticketIds: new Set([...asked, 20, 99]),
      });
      expect(many.ticketsById?.size).toBe(22);
      expect(many.ticketsById?.get(3)).toEqual(await getTicket(project, 3));
    });
  });

  test("a failure other than not-found is not skipped", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "First" });
      await project.close();
      const load = loadReferences(project, { ...NOTHING, ticketIds: new Set([1]) });
      await expect(load).rejects.toThrow("closed database");
    });
  });
});
