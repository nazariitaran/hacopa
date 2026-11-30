import { describe, expect, test } from "bun:test";
import type { ErrorDetails } from "../../../src/core/errors.ts";
import type { LaneChoice } from "../../../src/core/plan/lanes.ts";
import type { NewPlan, PlanRecord } from "../../../src/core/plan/record.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 26, 9, 30);
const LATER = NOW + 60_000;
/** One blank name and one with a control character; `tests/core` tries every rule. */
const BAD_NAMES = ["  ", "Esc\u001b[31m"];
const NO_LISTS = {
  include: { tickets: [], milestones: [] },
  exclude: { tickets: [], milestones: [] },
};

function create(store: Store, ticket: Partial<NewTicket> = {}): Promise<TicketRecord> {
  return store.createTicket({ title: "A ticket", ...ticket }, NOW);
}

/**
 * Alpha, Beta and Gamma. Ticket 1 is in Alpha and Done, 2 in Beta waiting for 5, 3 in Alpha waiting
 * for 2, 4 in none waiting for 1, and 5 in none. Gives the milestones' ids.
 */
async function seeded(store: Store): Promise<{ alpha: number; beta: number; gamma: number }> {
  const alpha = await store.createMilestone("Alpha");
  const beta = await store.createMilestone("Beta");
  const gamma = await store.createMilestone("Gamma");
  await create(store, { milestone: "Alpha", status: "Done" });
  await create(store, { milestone: "Beta" });
  await create(store, { milestone: "Alpha", dependsOn: [2] });
  await create(store, { dependsOn: [1] });
  await create(store);
  await store.updateTicket(2, { dependsOn: [5] }, NOW);
  return { alpha: alpha.id, beta: beta.id, gamma: gamma.id };
}

function plan(store: Store, name: string, lists: Omit<NewPlan, "name"> = {}): Promise<PlanRecord> {
  return store.createPlan({ name, ...lists });
}

async function ticketEtags(store: Store): Promise<Record<number, string>> {
  return Object.fromEntries((await store.listTickets()).map((t) => [t.id, t.etag]));
}

async function planEtags(store: Store): Promise<Record<number, string>> {
  return Object.fromEntries((await store.listPlans()).map((p) => [p.id, p.etag]));
}

/** The plans whose etags differ between two readings, by id. */
function changed(before: Record<number, string>, after: Record<number, string>): number[] {
  return Object.keys(before)
    .map(Number)
    .filter((id) => before[id] !== after[id]);
}

function lists(record: PlanRecord): Pick<PlanRecord, "include" | "exclude"> {
  return { include: record.include, exclude: record.exclude };
}

export function planContract(factory: StoreFactory): void {
  describe("plans", () => {
    describe("creating and reading", () => {
      test("a new project has none", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listPlans()).toEqual([]);
        });
      });

      test("a new plan has lanes off and no lists, and holds every ticket", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "All");
          expect(created).toEqual({
            id: 1,
            name: "All",
            description: null,
            lanes: "none",
            ...NO_LISTS,
            tickets: 5,
            complete: 1,
            etag: created.etag,
          });
          expect(created.etag).toMatch(/^[A-Za-z0-9]{6}$/);
          expect(new Set(Object.keys(created))).toEqual(
            new Set([
              "id",
              "name",
              "description",
              "lanes",
              "include",
              "exclude",
              "tickets",
              "complete",
              "etag",
            ]),
          );
          expect(JSON.parse(JSON.stringify(created))).toEqual(created);
          expect(await store.listPlans()).toEqual([created]);
          expect((await store.getPlan(created.id)).plan).toEqual(created);
        });
      });

      test("each list round-trips, ids in id order and milestones in milestone order, once each", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Mixed", {
            lanes: "assignee",
            include: { tickets: [5, 4, 5], milestones: ["gamma", "ALPHA", "alpha"] },
            exclude: { tickets: [3], milestones: ["Beta"] },
          });
          const expected = {
            include: { tickets: [4, 5], milestones: ["Alpha", "Gamma"] },
            exclude: { tickets: [3], milestones: ["Beta"] },
          };
          expect(lists(created)).toEqual(expected);
          expect(created).toMatchObject({ lanes: "assignee", tickets: 3, complete: 1 });
          await withOpenedStore(factory, (await store.getProject()).id, async (again) => {
            expect(await again.listPlans()).toEqual([created]);
          });
        });
      });

      test("lists the plans by name ignoring case, each with its counts", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "beta", { include: { milestones: ["Beta"] } });
          await plan(store, "Alpha", { include: { milestones: ["Alpha"] } });
          await plan(store, "Ärger", { include: { tickets: [4, 5] } });
          await plan(store, "gamma", { include: { milestones: ["Gamma"] } });
          const listed = await store.listPlans();
          expect(listed.map((p) => [p.name, p.tickets, p.complete])).toEqual([
            ["Alpha", 2, 1],
            ["beta", 1, 0],
            ["gamma", 0, 0],
            ["Ärger", 2, 0],
          ]);
        });
      });

      test("the counts follow a status change, which gives no plan a new etag", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Alpha", { include: { milestones: ["Alpha"] } });
          await store.updateTicket(3, { status: "Done" }, LATER);
          expect(await store.listPlans()).toEqual([{ ...created, complete: 2 }]);
        });
      });

      test("the listed counts are those of the tickets each plan holds", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await store.updateTicket(5, { status: "Done" }, NOW);
          const all = await plan(store, "All");
          const notAlpha = await plan(store, "Not alpha", {
            exclude: { tickets: [4], milestones: ["alpha"] },
          });
          const picked = await plan(store, "Picked", { include: { tickets: [1, 4] } });
          const mixed = await plan(store, "Mixed", {
            include: { tickets: [3, 5], milestones: ["Beta"] },
            exclude: { tickets: [2], milestones: ["Alpha"] },
          });
          const empty = await plan(store, "Empty", { include: { milestones: ["Gamma"] } });
          const counts = (record: PlanRecord) => [record.name, record.tickets, record.complete];
          const held = [];
          for (const { id } of [all, empty, mixed, notAlpha, picked]) {
            held.push(counts((await store.getPlan(id)).plan));
          }
          expect(held).toEqual([
            ["All", 5, 2],
            ["Empty", 0, 0],
            ["Mixed", 2, 1],
            ["Not alpha", 2, 1],
            ["Picked", 2, 1],
          ]);
          expect((await store.listPlans()).map(counts)).toEqual(held);
        });
      });

      test("get gives the plan's tickets and their outside dependencies in rank order", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Alpha", { include: { milestones: ["Alpha"] } });
          await store.moveTicket(3, "top");
          const got = await store.getPlan(created.id);
          expect(got.plan).toMatchObject({ name: "Alpha", tickets: 2, complete: 1 });
          expect(got.tickets.map((t) => t.id)).toEqual([3, 1, 2]);
          expect(got.tickets[0]).toEqual(await store.getTicket(3));
          expect([...got.outside]).toEqual([[2, false]]);
          await store.updateTicket(5, { status: "Done" }, LATER);
          expect([...(await store.getPlan(created.id)).outside]).toEqual([[2, true]]);
        });
      });

      test("an empty plan draws nothing", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Gamma", { include: { milestones: ["Gamma"] } });
          const got = await store.getPlan(created.id);
          expect([got.tickets, [...got.outside], got.plan.tickets]).toEqual([[], [], 0]);
        });
      });

      test("an id no plan has is not-found on every call that addresses it", async () => {
        await withNewStore(factory, async (store) => {
          await plan(store, "Real");

          for (const call of [
            () => store.getPlan(9),
            () => store.updatePlan(9, { lanes: "assignee" }),
            () => store.updatePlan(9, { name: "Other" }),
            () => store.deletePlan(9),
          ]) {
            const error = await rejectionOf(call());
            expect([error.code, error.details, error.message]).toEqual([
              "not-found",
              { id: 9 },
              "plan 9 does not exist",
            ]);
          }
        });
      });
    });

    describe("names", () => {
      test("are unique ignoring case, letters outside ASCII included, on create and rename", async () => {
        await withNewStore(factory, async (store) => {
          await plan(store, "Über");
          const other = await plan(store, "Other");
          for (const call of [
            () => plan(store, "über"),
            () => store.updatePlan(other.id, { name: "ÜBER" }),
            () => store.updatePlan(other.id, { name: "über" }, other.etag),
          ]) {
            const error = await rejectionOf(call());
            expect([error.code, error.details]).toEqual(["name-taken", { name: "Über" }]);
          }
          expect((await store.listPlans()).map((p) => [p.name, p.etag])).toEqual([
            ["Other", other.etag],
            ["Über", expect.any(String)],
          ]);
        });
      });

      test("a blank name or one holding a control character is refused", async () => {
        await withNewStore(factory, async (store) => {
          const kept = await plan(store, "Kept");
          for (const name of BAD_NAMES) {
            for (const call of [
              () => plan(store, name),
              () => store.updatePlan(kept.id, { name }),
            ]) {
              const error = await rejectionOf(call());
              expect([error.code, error.details]).toEqual(["validation", { rule: "plan-name" }]);
            }
          }
          expect(await store.listPlans()).toEqual([kept]);
        });
      });

      test("a rename returns the plan and its previous name; a change of case is one", async () => {
        await withNewStore(factory, async (store) => {
          const created = await plan(store, "All");
          const renamed = await store.updatePlan(created.id, { name: "Everything" });
          expect(renamed).toEqual({
            plan: { ...created, name: "Everything", etag: renamed.plan.etag },
            previousName: "All",
          });
          expect(renamed.plan.etag).not.toBe(created.etag);
          const cased = await store.updatePlan(created.id, { name: "EVERYTHING" });
          expect([cased.previousName, cased.plan.name]).toEqual(["Everything", "EVERYTHING"]);
          expect(cased.plan.etag).not.toBe(renamed.plan.etag);
          const same = await store.updatePlan(created.id, { name: "EVERYTHING" });
          expect(same).toEqual({ plan: cased.plan, previousName: "EVERYTHING" });
        });
      });
    });

    describe("updating", () => {
      test("a list given replaces that list and leaves the others", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const { id } = await plan(store, "Full", {
            include: { tickets: [4], milestones: ["Alpha"] },
            exclude: { tickets: [3], milestones: ["Beta"] },
          });
          let updated = (await store.updatePlan(id, { include: { tickets: [5, 2] } })).plan;
          expect(lists(updated)).toEqual({
            include: { tickets: [2, 5], milestones: ["Alpha"] },
            exclude: { tickets: [3], milestones: ["Beta"] },
          });
          updated = (await store.updatePlan(id, { exclude: { milestones: [] } })).plan;
          expect(lists(updated)).toEqual({
            include: { tickets: [2, 5], milestones: ["Alpha"] },
            exclude: { tickets: [3], milestones: [] },
          });
          updated = (await store.updatePlan(id, { lanes: "assignee" })).plan;
          expect(updated.lanes).toBe("assignee");
          expect(lists(updated)).toEqual({
            include: { tickets: [2, 5], milestones: ["Alpha"] },
            exclude: { tickets: [3], milestones: [] },
          });
          updated = (
            await store.updatePlan(id, {
              include: { tickets: [], milestones: ["Gamma"] },
              exclude: { tickets: [] },
            })
          ).plan;
          expect(lists(updated)).toEqual({
            include: { tickets: [], milestones: ["Gamma"] },
            exclude: { tickets: [], milestones: [] },
          });
          expect((await store.listPlans())[0]).toEqual(updated);
        });
      });

      test("a ticket can move from one list to the other in one write", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const { id } = await plan(store, "Swap", {
            include: { tickets: [1] },
            exclude: { milestones: ["Beta"] },
          });
          const swapped = await store.updatePlan(id, {
            include: { tickets: [], milestones: ["Beta"] },
            exclude: { tickets: [1], milestones: [] },
          });
          expect(lists(swapped.plan)).toEqual({
            include: { tickets: [], milestones: ["Beta"] },
            exclude: { tickets: [1], milestones: [] },
          });
        });
      });

      test("each change gives a new etag, and one that changes nothing gives none", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          let current = await plan(store, "Q", { include: { tickets: [1, 2] } });
          for (const change of [
            { lanes: "assignee" as const },
            { include: { tickets: [1] } },
            { include: { milestones: ["Alpha"] } },
            { exclude: { tickets: [3] } },
            { exclude: { milestones: ["Beta"] } },
            { description: "Why" },
            { description: "" },
            { description: "Again" },
            { name: "P" },
          ]) {
            const { plan: updated } = await store.updatePlan(current.id, change);
            expect(updated.etag).not.toBe(current.etag);
            current = updated;
          }
          const before = (await store.getPlan(current.id)).plan;
          expect(before).toEqual(current);
          for (const change of [
            {},
            { lanes: before.lanes },
            { include: { tickets: [1, 1] } },
            { include: { milestones: ["ALPHA"] } },
            { exclude: { tickets: [3], milestones: ["beta"] } },
            { description: "Again" },
          ]) {
            const same = await store.updatePlan(current.id, change, before.etag);
            expect(same).toEqual({ plan: before, previousName: "P" });
          }
        });
      });

      test("a description is set on create and changed or cleared on update; empty is none", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const a = await plan(store, "A", { description: "# Why\n\nBecause." });
          expect(a.description).toBe("# Why\n\nBecause.");
          expect((await plan(store, "B", { description: "" })).description).toBeNull();
          expect((await store.getPlan(a.id)).plan.description).toBe("# Why\n\nBecause.");
          const changed = await store.updatePlan(a.id, { description: "Other" });
          expect(changed.plan.description).toBe("Other");
          expect((await store.updatePlan(a.id, { description: null })).plan.description).toBeNull();
          expect((await store.listPlans()).map((each) => each.description)).toEqual([null, null]);
        });
      });

      test("a stale etag is refused before any other rule, with nothing written", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const loaded = await plan(store, "Mine", { include: { tickets: [1] } });
          await plan(store, "Taken");
          const { plan: current } = await store.updatePlan(loaded.id, { lanes: "assignee" });
          for (const [change, other] of [
            [{ lanes: "none" }, "a lane change"],
            [{}, "no change at all"],
            [{ name: "Taken" }, "a taken name"],
            [{ include: { tickets: [99] } }, "an unknown ticket"],
            [{ include: { milestones: ["Nope"] } }, "an unknown milestone"],
            [{ exclude: { tickets: [1] } }, "an overlap"],
          ] as const) {
            const error = await rejectionOf(store.updatePlan(loaded.id, change, loaded.etag));
            expect({ other, code: error.code, details: error.details }).toEqual({
              other,
              code: "conflict",
              details: { id: loaded.id, ifEtag: loaded.etag, etag: current.etag },
            });
          }
          expect((await store.getPlan(loaded.id)).plan).toEqual(current);
          const malformed = await rejectionOf(store.updatePlan(loaded.id, { lanes: "none" }, "x"));
          expect([malformed.code, malformed.details]).toEqual(["validation", { rule: "etag" }]);
          const fresh = await store.updatePlan(loaded.id, { lanes: "none" }, current.etag);
          expect(fresh.plan.lanes).toBe("none");
        });
      });

      test("an unknown lane choice is refused", async () => {
        await withNewStore(factory, async (store) => {
          const { id } = await plan(store, "P");
          const lanes = "status" as LaneChoice;
          for (const call of [
            () => store.createPlan({ name: "Q", lanes }),
            () => store.updatePlan(id, { lanes }),
          ]) {
            const error = await rejectionOf(call());
            expect([error.code, error.details]).toEqual([
              "validation",
              { rule: "plan-lanes", lanes: ["none", "assignee"] },
            ]);
          }
          expect((await store.listPlans()).map((p) => [p.name, p.lanes])).toEqual([["P", "none"]]);
        });
      });
    });

    describe("refusing a list", () => {
      test("an unknown ticket, an unknown milestone and an overlap on create write nothing", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const cases: [Omit<NewPlan, "name">, ErrorDetails][] = [
            [{ include: { tickets: [1, 9] } }, { rule: "unknown-ticket", id: 9 }],
            [{ exclude: { tickets: [0] } }, { rule: "unknown-ticket", id: 0 }],
            [
              { exclude: { milestones: ["Alpha", "Nope"] } },
              { rule: "unknown-milestone", name: "Nope", milestones: ["Alpha", "Beta", "Gamma"] },
            ],
            [
              { include: { tickets: [1, 2] }, exclude: { tickets: [2] } },
              { rule: "plan-overlap", tickets: [2], milestones: [] },
            ],
            [
              { include: { milestones: ["alpha"] }, exclude: { milestones: ["ALPHA"] } },
              { rule: "plan-overlap", tickets: [], milestones: ["Alpha"] },
            ],
          ];
          for (const [lists, details] of cases) {
            const error = await rejectionOf(plan(store, "New", lists));
            expect([error.code, error.details]).toEqual(["validation", details]);
          }
          expect(await store.listPlans()).toEqual([]);
          expect((await plan(store, "New")).id).toBe(1);
        });
      });

      test("an overlap between a new list and a kept one is refused, as are unknown names, with nothing written", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Kept", {
            include: { tickets: [1], milestones: ["Alpha"] },
            exclude: { tickets: [4], milestones: ["Beta"] },
          });
          const cases: [Parameters<Store["updatePlan"]>[1], ErrorDetails][] = [
            [{ exclude: { tickets: [1] } }, { rule: "plan-overlap", tickets: [1], milestones: [] }],
            [
              { include: { tickets: [4, 5] } },
              { rule: "plan-overlap", tickets: [4], milestones: [] },
            ],
            [
              { exclude: { milestones: ["alpha"] } },
              { rule: "plan-overlap", tickets: [], milestones: ["Alpha"] },
            ],
            [
              { include: { milestones: ["Beta", "Gamma"] } },
              { rule: "plan-overlap", tickets: [], milestones: ["Beta"] },
            ],
            [{ include: { tickets: [7] } }, { rule: "unknown-ticket", id: 7 }],
            [
              { exclude: { milestones: ["Delta"] } },
              { rule: "unknown-milestone", name: "Delta", milestones: ["Alpha", "Beta", "Gamma"] },
            ],
          ];
          for (const [change, details] of cases) {
            const error = await rejectionOf(store.updatePlan(created.id, change, created.etag));
            expect([error.code, error.details]).toEqual(["validation", details]);
          }
          expect(await store.listPlans()).toEqual([created]);
        });
      });

      test("a list looks its tickets and milestones up when it is written", async () => {
        await withNewStore(factory, async (store) => {
          const { gamma } = await seeded(store);
          const { id } = await plan(store, "P");
          await store.deleteTicket(5, LATER);
          await store.deleteMilestone(gamma, LATER);
          const ticket = await rejectionOf(store.updatePlan(id, { include: { tickets: [5] } }));
          expect(ticket.details).toEqual({ rule: "unknown-ticket", id: 5 });
          const milestone = await rejectionOf(
            store.updatePlan(id, { include: { milestones: ["Gamma"] } }),
          );
          expect(milestone.details).toMatchObject({ rule: "unknown-milestone", name: "Gamma" });
        });
      });
    });

    describe("deleting a plan", () => {
      test("returns it as it was and frees its name; a deleted id is never given again", async () => {
        await withNewStore(factory, async (store) => {
          const { beta } = await seeded(store);
          await plan(store, "First");
          const second = await plan(store, "Second", {
            include: { tickets: [1], milestones: ["Beta"] },
          });
          expect(await store.deletePlan(second.id)).toEqual({ deleted: second });
          expect((await store.listPlans()).map((p) => p.name)).toEqual(["First"]);
          expect((await plan(store, "Third")).id).toBe(3);
          const again = await plan(store, "second");
          expect([again.id, lists(again)]).toEqual([4, NO_LISTS]);
          expect((await store.deleteTicket(1, LATER)).changedPlanIds).toEqual([]);
          expect((await store.deleteMilestone(beta, LATER)).changedPlanIds).toEqual([]);
        });
      });
    });

    describe("ticket and milestone writes", () => {
      test("deleting a ticket takes it out of every plan's lists and gives those plans, and only them, new etags", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "Includes", { include: { tickets: [4, 5] } });
          await plan(store, "Excludes", { exclude: { tickets: [4] } });
          await plan(store, "Other", { include: { tickets: [5] } });
          await plan(store, "Unlisted");
          const plansBefore = await planEtags(store);
          const { 4: _, ...ticketsBefore } = await ticketEtags(store);
          const deletion = await store.deleteTicket(4, LATER);
          expect([deletion.changedTicketIds, deletion.changedPlanIds]).toEqual([[], [1, 2]]);
          expect(changed(plansBefore, await planEtags(store))).toEqual([1, 2]);
          expect(await ticketEtags(store)).toEqual(ticketsBefore);
          const five = { ...NO_LISTS, include: { tickets: [5], milestones: [] } };
          expect((await store.listPlans()).map((p) => [p.name, lists(p), p.tickets])).toEqual([
            ["Excludes", NO_LISTS, 4],
            ["Includes", five, 1],
            ["Other", five, 1],
            ["Unlisted", NO_LISTS, 4],
          ]);
          const dependedOn = await store.deleteTicket(5, LATER);
          expect([dependedOn.changedTicketIds, dependedOn.changedPlanIds]).toEqual([[2], [1, 3]]);
        });
      });

      test("deleting a ticket a plan holds through a milestone changes no plan's etag", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Alpha", { include: { milestones: ["Alpha"] } });
          const deletion = await store.deleteTicket(3, LATER);
          expect([deletion.changedTicketIds, deletion.changedPlanIds]).toEqual([[], []]);
          expect(await store.listPlans()).toEqual([{ ...created, tickets: 1 }]);
        });
      });

      test("deleting a milestone takes it out of every plan's lists and gives those plans, and only them, new etags", async () => {
        await withNewStore(factory, async (store) => {
          const milestones = await seeded(store);
          const includesPlan = await plan(store, "Includes", {
            include: { milestones: ["Gamma", "Alpha"] },
          });
          await plan(store, "Other", { include: { milestones: ["Beta"] } });
          await plan(store, "Excludes", { exclude: { milestones: ["gamma"] } });
          const plansBefore = await planEtags(store);
          const ticketsBefore = await ticketEtags(store);
          const deletion = await store.deleteMilestone(milestones.gamma, LATER);
          expect([deletion.changedTicketIds, deletion.changedPlanIds]).toEqual([[], [1, 3]]);
          expect(changed(plansBefore, await planEtags(store))).toEqual([1, 3]);
          expect(await ticketEtags(store)).toEqual(ticketsBefore);
          expect((await store.listPlans()).map((p) => [p.name, lists(p)])).toEqual([
            ["Excludes", NO_LISTS],
            ["Includes", { ...NO_LISTS, include: { tickets: [], milestones: ["Alpha"] } }],
            ["Other", { ...NO_LISTS, include: { tickets: [], milestones: ["Beta"] } }],
          ]);

          const middle = await planEtags(store);
          const alpha = await store.deleteMilestone(milestones.alpha, LATER);
          expect([alpha.changedTicketIds, alpha.changedPlanIds]).toEqual([[1, 3], [1]]);
          expect(changed(middle, await planEtags(store))).toEqual([1]);
          const includes = (await store.getPlan(includesPlan.id)).plan;
          expect([lists(includes), includes.tickets]).toEqual([NO_LISTS, 5]);
        });
      });

      test("a milestone rename shows in the plans that list it and gives them, and only them, new etags", async () => {
        await withNewStore(factory, async (store) => {
          const { alpha, gamma } = await seeded(store);
          const includes = await plan(store, "Includes", {
            include: { milestones: ["Alpha", "Beta"] },
          });
          await plan(store, "Excludes", { exclude: { milestones: ["alpha"] } });
          await plan(store, "Other", { include: { milestones: ["Gamma"] } });
          const before = await planEtags(store);
          const renamed = await store.updateMilestone(alpha, { name: "First" }, LATER);
          expect([renamed.changedTicketIds, renamed.changedPlanIds]).toEqual([
            [1, 3],
            [1, 2],
          ]);
          expect(changed(before, await planEtags(store))).toEqual([1, 2]);
          expect((await store.listPlans()).map((p) => [p.name, lists(p)])).toEqual([
            ["Excludes", { ...NO_LISTS, exclude: { tickets: [], milestones: ["First"] } }],
            ["Includes", { ...NO_LISTS, include: { tickets: [], milestones: ["First", "Beta"] } }],
            ["Other", { ...NO_LISTS, include: { tickets: [], milestones: ["Gamma"] } }],
          ]);
          const cased = await planEtags(store);
          expect(
            (await store.updateMilestone(alpha, { name: "FIRST" }, LATER)).changedPlanIds,
          ).toEqual([1, 2]);
          expect(changed(cased, await planEtags(store))).toEqual([1, 2]);
          const kept = await planEtags(store);
          expect(
            (await store.updateMilestone(alpha, { name: "FIRST" }, LATER)).changedPlanIds,
          ).toEqual([]);
          expect(
            (await store.updateMilestone(alpha, { date: "2027-01-31" }, LATER)).changedPlanIds,
          ).toEqual([]);
          await store.moveMilestone(gamma, "before", "FIRST");
          expect(await planEtags(store)).toEqual(kept);
          expect((await store.getPlan(includes.id)).plan.include.milestones).toEqual([
            "FIRST",
            "Beta",
          ]);
        });
      });

      test("a ticket edit, a move and a dependency change give no plan a new etag", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "Listed", { include: { tickets: [1, 2] } });
          const before = await planEtags(store);
          await store.updateTicket(1, { title: "Renamed", assignee: "ada" }, LATER);
          await store.updateTicket(2, { dependsOn: [] }, LATER);
          await store.moveTicket(2, "top");
          expect(await planEtags(store)).toEqual(before);
        });
      });
    });
  });
}
