import { describe, expect, test } from "bun:test";
import type { NewPlan, PlanChange, PlanRecord } from "../../../src/core/entities/plan.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/entities/ticket.ts";
import type { ErrorDetails } from "../../../src/core/errors.ts";
import type { LaneChoice } from "../../../src/core/plan/lanes.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 26, 9, 30);
const LATER = NOW + 60_000;
/** One blank name and one with a control character; `tests/core` tries every rule. */
const BAD_NAMES = ["  ", "Esc\u001b[31m"];

function create(store: Store, ticket: Partial<NewTicket> = {}): Promise<TicketRecord> {
  return store.createTicket({ title: "A ticket", ...ticket }, NOW);
}

/**
 * Alpha, Beta and Gamma. Ticket 1 is in Alpha and Done, tagged ui and assigned to ada; 2 in Beta
 * waiting for 5, tagged api; 3 in Alpha waiting for 2, titled "Ship it"; 4 in none waiting for 1,
 * tagged ui and api; and 5 in none. Gives the milestones' ids.
 */
async function seeded(store: Store): Promise<{ alpha: number; beta: number; gamma: number }> {
  const alpha = await store.createMilestone("Alpha");
  const beta = await store.createMilestone("Beta");
  const gamma = await store.createMilestone("Gamma");
  await create(store, { milestone: "Alpha", status: "Done", tags: ["ui"], assignee: "ada" });
  await create(store, { milestone: "Beta", tags: ["api"] });
  await create(store, { milestone: "Alpha", dependsOn: [2], title: "Ship it" });
  await create(store, { dependsOn: [1], tags: ["ui", "api"] });
  await create(store);
  await store.updateTicket(2, { dependsOn: [5] }, NOW);
  return { alpha: alpha.id, beta: beta.id, gamma: gamma.id };
}

function plan(store: Store, name: string, fields: Omit<NewPlan, "name"> = {}): Promise<PlanRecord> {
  return store.createPlan({ name, ...fields });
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

async function filters(store: Store): Promise<[string, string | null][]> {
  return (await store.listPlans()).map((p) => [p.name, p.filter]);
}

export function planContract(factory: StoreFactory): void {
  describe("plans", () => {
    describe("creating and reading", () => {
      test("a new project has none", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listPlans()).toEqual([]);
        });
      });

      test("a new plan has lanes off and no filter, and holds every ticket", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "All");
          expect(created).toEqual({
            id: 1,
            name: "All",
            description: null,
            lanes: "none",
            filter: null,
            missing: [],
            tickets: 5,
            complete: 1,
            etag: created.etag,
          });
          expect(created.etag).toMatch(/^[A-Za-z0-9]{6}$/);
          expect(Object.keys(created)).toEqual([
            "id",
            "name",
            "description",
            "lanes",
            "filter",
            "missing",
            "tickets",
            "complete",
            "etag",
          ]);
          expect(JSON.parse(JSON.stringify(created))).toEqual(created);
          expect(await store.listPlans()).toEqual([created]);
          expect((await store.getPlan(created.id)).plan).toEqual(created);
        });
      });

      test("the filter round-trips as written; a blank one is none", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const written = '  milestone in ("alpha",  "BETA")\n  and tag != "ui"\n';
          const created = await plan(store, "Mixed", { lanes: "assignee", filter: written });
          expect(created).toMatchObject({ filter: written, lanes: "assignee", tickets: 2 });
          await withOpenedStore(factory, (await store.getProject()).id, async (again) => {
            expect(await again.listPlans()).toEqual([created]);
          });
          expect((await plan(store, "Blank", { filter: " \n " })).filter).toBeNull();
          expect((await plan(store, "Null", { filter: null })).filter).toBeNull();
        });
      });

      test("lists the plans by name ignoring case, each with its counts", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "beta", { filter: 'milestone = "Beta"' });
          await plan(store, "Alpha", { filter: 'milestone = "Alpha"' });
          await plan(store, "Ärger", { filter: "id in (4, 5)" });
          await plan(store, "gamma", { filter: 'milestone = "Gamma"' });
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
          const created = await plan(store, "Alpha", { filter: 'milestone = "Alpha"' });
          await store.updateTicket(3, { status: "Done" }, LATER);
          expect(await store.listPlans()).toEqual([{ ...created, complete: 2 }]);
        });
      });

      test("the listed counts are those of the tickets each plan's filter holds", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await store.updateTicket(5, { status: "Done" }, NOW);
          const cases: [string, string | null, number, number][] = [
            ["All", null, 5, 2],
            ["Empty", 'milestone = "Gamma"', 0, 0],
            ["Grouped", '(milestone = "Beta" or id = 3) and tag != "api"', 1, 0],
            ["No milestone", "milestone = none", 2, 1],
            ["Not alpha", 'milestone != "alpha" and id != 4', 2, 1],
            ["Picked", "id in (1, 4)", 2, 1],
            ["Tagged", 'tag = "UI" or assignee = "Ada"', 2, 1],
            ["Titled", 'title = "ship IT" or tag not in ("ui", none)', 2, 0],
            ["Untagged", "tag = none", 2, 1],
          ];
          for (const [name, filter] of cases) await plan(store, name, { filter });
          const counts = (record: PlanRecord) => [record.name, record.tickets, record.complete];
          const listed = await store.listPlans();
          expect(listed.map(counts)).toEqual(
            cases.map(([name, , tickets, complete]) => [name, tickets, complete]),
          );
          for (const record of listed) {
            expect(counts((await store.getPlan(record.id)).plan)).toEqual(counts(record));
          }
        });
      });

      test("get gives the plan's tickets and their outside dependencies in rank order", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "Alpha", { filter: 'milestone = "Alpha"' });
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
          const created = await plan(store, "Gamma", { filter: 'milestone = "Gamma"' });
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
      test("a filter given replaces the filter and leaves the rest; blank or null clears it", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const { id } = await plan(store, "P", {
            filter: 'milestone = "Alpha"',
            description: "Why",
          });
          let updated = (await store.updatePlan(id, { filter: "id in (2, 5)" })).plan;
          expect([updated.filter, updated.description, updated.tickets]).toEqual([
            "id in (2, 5)",
            "Why",
            2,
          ]);
          updated = (await store.updatePlan(id, { lanes: "assignee" })).plan;
          expect([updated.filter, updated.lanes]).toEqual(["id in (2, 5)", "assignee"]);
          updated = (await store.updatePlan(id, { filter: "  " })).plan;
          expect([updated.filter, updated.tickets]).toEqual([null, 5]);
          await store.updatePlan(id, { filter: "id = 1" });
          expect((await store.updatePlan(id, { filter: null })).plan.filter).toBeNull();
          expect((await store.listPlans())[0]?.filter).toBeNull();
        });
      });

      test("each change gives a new etag, and one that changes nothing gives none", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          let current = await plan(store, "Q", { filter: "id in (1, 2)" });
          const changes: PlanChange[] = [
            { lanes: "assignee" },
            { filter: "id = 1" },
            { filter: "id  =  1" },
            { filter: null },
            { filter: 'milestone = "Alpha"' },
            { description: "Why" },
            { description: "" },
            { description: "Again" },
            { name: "P" },
          ];
          for (const change of changes) {
            const { plan: updated } = await store.updatePlan(current.id, change);
            expect(updated.etag).not.toBe(current.etag);
            current = updated;
          }
          const before = (await store.getPlan(current.id)).plan;
          expect(before).toEqual(current);
          const same: PlanChange[] = [
            {},
            { lanes: before.lanes },
            { filter: 'milestone = "Alpha"' },
            { description: "Again" },
          ];
          for (const change of same) {
            expect(await store.updatePlan(current.id, change, before.etag)).toEqual({
              plan: before,
              previousName: "P",
            });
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

      test("a stale etag is refused before any rule the write looks up, with nothing written", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const loaded = await plan(store, "Mine", { filter: "id = 1" });
          await plan(store, "Taken");
          const { plan: current } = await store.updatePlan(loaded.id, { lanes: "assignee" });
          for (const [change, other] of [
            [{ lanes: "none" }, "a lane change"],
            [{}, "no change at all"],
            [{ name: "Taken" }, "a taken name"],
            [{ filter: "id = 99" }, "an unknown ticket"],
            [{ filter: 'milestone = "Nope"' }, "an unknown milestone"],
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

    describe("refusing a filter", () => {
      test("one that does not parse, or names an id, a title or a milestone the project lacks, writes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const kept = await plan(store, "Kept", { filter: "id = 1" });
          const cases: [string, ErrorDetails][] = [
            ['milestone = "Alpha" or', { rule: "plan-filter", line: 1, column: 23 }],
            ["id in (1,\n 9)", { rule: "plan-filter", line: 2, column: 2, field: "id", value: 9 }],
            [
              'milestone in ("alpha", "Nope")',
              { rule: "plan-filter", line: 1, column: 24, field: "milestone", value: "Nope" },
            ],
            ['title = "Ship"', { rule: "plan-filter", line: 1, column: 9, field: "title" }],
          ];
          for (const [filter, details] of cases) {
            for (const call of [
              () => plan(store, "New", { filter }),
              () => store.updatePlan(kept.id, { filter }, kept.etag),
            ]) {
              const error = await rejectionOf(call());
              expect([error.code, error.details]).toEqual(["validation", details]);
            }
          }
          expect(await store.listPlans()).toEqual([kept]);
          expect((await plan(store, "New")).id).toBe(2);
        });
      });

      test("a tag or an assignee need not exist", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const created = await plan(store, "P", {
            filter: 'tag = "later" or assignee = "nobody"',
          });
          expect([created.tickets, created.missing]).toEqual([0, []]);
        });
      });

      test("what the filter names is looked up when it is written", async () => {
        await withNewStore(factory, async (store) => {
          const { gamma } = await seeded(store);
          const { id } = await plan(store, "P");
          await store.deleteTicket(5, LATER);
          await store.deleteMilestone(gamma, LATER);
          const ticket = await rejectionOf(store.updatePlan(id, { filter: "id = 5" }));
          expect(ticket.details).toMatchObject({ rule: "plan-filter", field: "id", value: 5 });
          const milestone = await rejectionOf(
            store.updatePlan(id, { filter: 'milestone = "Gamma"' }),
          );
          expect(milestone.details).toMatchObject({ field: "milestone", value: "Gamma" });
        });
      });

      test("what the replaced filter named may stay missing, but nothing new may be", async () => {
        await withNewStore(factory, async (store) => {
          const { gamma } = await seeded(store);
          const { id } = await plan(store, "P", { filter: 'milestone = "Gamma" or id = 5' });
          await store.deleteTicket(5, LATER);
          await store.deleteMilestone(gamma, LATER);
          const kept = await store.updatePlan(id, {
            filter: 'milestone = "gamma" or id = 5 or id = 1',
          });
          expect(kept.plan.missing).toEqual([
            { field: "milestone", value: "gamma" },
            { field: "id", value: 5 },
          ]);
          expect((await store.updatePlan(id, { lanes: "assignee" })).plan.lanes).toBe("assignee");
          const added = await rejectionOf(
            store.updatePlan(id, { filter: 'milestone = "gamma" or id = 5 or id = 6' }),
          );
          expect(added.details).toMatchObject({ field: "id", value: 6 });
        });
      });
    });

    describe("deleting a plan", () => {
      test("returns it as it was and frees its name; a deleted id is never given again", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "First");
          const second = await plan(store, "Second", { filter: 'id = 1 or milestone = "Beta"' });
          expect(await store.deletePlan(second.id)).toEqual({ deleted: second });
          expect((await store.listPlans()).map((p) => p.name)).toEqual(["First"]);
          expect((await plan(store, "Third")).id).toBe(3);
          const again = await plan(store, "second");
          expect([again.id, again.filter]).toEqual([4, null]);
        });
      });
    });

    describe("ticket, milestone and tag writes", () => {
      test("deleting a ticket or a milestone a filter names leaves every plan as it was, the names missing", async () => {
        await withNewStore(factory, async (store) => {
          const { gamma, alpha } = await seeded(store);
          await plan(store, "Named", {
            filter: 'id in (4, 5) or milestone in ("Gamma", "Alpha")',
          });
          await plan(store, "Other", { filter: 'milestone = "Beta"' });
          const before = await planEtags(store);
          await store.deleteTicket(4, LATER);
          await store.deleteMilestone(gamma, LATER);
          await store.deleteMilestone(alpha, LATER);
          expect(await planEtags(store)).toEqual(before);
          const listed = await store.listPlans();
          expect(listed.map((p) => [p.name, p.missing, p.tickets])).toEqual([
            [
              "Named",
              [
                { field: "id", value: 4 },
                { field: "milestone", value: "Gamma" },
                { field: "milestone", value: "Alpha" },
              ],
              1,
            ],
            ["Other", [], 1],
          ]);
          const named = listed[0] as PlanRecord;
          expect((await store.getPlan(named.id)).plan).toEqual(named);
        });
      });

      test("a title no ticket has any more is missing", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          const { id } = await plan(store, "P", { filter: 'title = "ship it"' });
          await store.updateTicket(3, { title: "Shipped" }, LATER);
          expect((await store.getPlan(id)).plan).toMatchObject({
            filter: 'title = "ship it"',
            missing: [{ field: "title", value: "ship it" }],
            tickets: 0,
          });
        });
      });

      test("a milestone rename rewrites the filters that name it and gives them, and only them, new etags", async () => {
        await withNewStore(factory, async (store) => {
          const { alpha, gamma } = await seeded(store);
          const includes = await plan(store, "Includes", {
            filter: 'milestone in ("Alpha", "Beta")\n  or tag = "alpha"',
          });
          await plan(store, "Excludes", { filter: 'milestone != "alpha"' });
          await plan(store, "Other", { filter: 'milestone = "Gamma"' });
          const before = await planEtags(store);
          const renamed = await store.updateMilestone(alpha, { name: 'First "one"' }, LATER);
          expect([renamed.changedTicketIds, renamed.changedPlanIds]).toEqual([
            [1, 3],
            [1, 2],
          ]);
          expect(changed(before, await planEtags(store))).toEqual([1, 2]);
          expect(await filters(store)).toEqual([
            ["Excludes", 'milestone != "First \\"one\\""'],
            ["Includes", 'milestone in ("First \\"one\\"", "Beta")\n  or tag = "alpha"'],
            ["Other", 'milestone = "Gamma"'],
          ]);
          expect((await store.getPlan(includes.id)).plan).toMatchObject({
            tickets: 3,
            missing: [],
          });
          const cased = await planEtags(store);
          expect(
            (await store.updateMilestone(alpha, { name: 'FIRST "ONE"' }, LATER)).changedPlanIds,
          ).toEqual([1, 2]);
          expect(changed(cased, await planEtags(store))).toEqual([1, 2]);
          const kept = await planEtags(store);
          expect(
            (await store.updateMilestone(alpha, { name: 'FIRST "ONE"' }, LATER)).changedPlanIds,
          ).toEqual([]);
          expect(
            (await store.updateMilestone(alpha, { date: "2027-01-31" }, LATER)).changedPlanIds,
          ).toEqual([]);
          await store.moveMilestone(gamma, "before", 'FIRST "ONE"');
          expect(await planEtags(store)).toEqual(kept);
        });
      });

      test("a tag rename rewrites the filters that name it and gives them, and only them, new etags", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "Tagged", { filter: 'tag in ("UI", "api") and assignee != "ui"' });
          await plan(store, "Other", { filter: 'tag = "api"' });
          const before = await planEtags(store);
          const renamed = await store.renameTag("ui", "frontend", LATER);
          expect(renamed.changedPlanIds).toEqual([1]);
          expect(changed(before, await planEtags(store))).toEqual([1]);
          expect(await filters(store)).toEqual([
            ["Other", 'tag = "api"'],
            ["Tagged", 'tag in ("frontend", "api") and assignee != "ui"'],
          ]);
          expect((await store.renameTag("frontend", "frontend", LATER)).changedPlanIds).toEqual([]);
        });
      });

      test("a ticket edit, a move and a dependency change give no plan a new etag", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await plan(store, "Listed", { filter: 'id in (1, 2) or title = "Ship it"' });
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
