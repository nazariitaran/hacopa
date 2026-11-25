import { describe, expect, test } from "bun:test";
import type { MilestoneRecord } from "../../../src/core/milestone.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 25, 9, 30);
const LATER = NOW + 60_000;
const BAD_NAMES = ["", "  ", "Two\nlines", "Tab\there", "Esc\u001b[31m", "Del\u007f"];

function create(store: Store, ticket: Partial<NewTicket> = {}): Promise<TicketRecord> {
  return store.createTicket({ title: "A ticket", ...ticket }, NOW);
}

async function names(store: Store): Promise<string[]> {
  return (await store.listMilestones()).map((m) => m.name);
}

async function positions(store: Store): Promise<[string, number][]> {
  return (await store.listMilestones()).map((m) => [m.name, m.position]);
}

async function milestonesById(store: Store): Promise<Record<number, string | null>> {
  return Object.fromEntries((await store.listTickets()).map((t) => [t.id, t.milestone]));
}

/** Alpha, Beta and Gamma; tickets 1 and 3 in Alpha, 2 in Beta, 4 in none. */
async function planned(store: Store): Promise<TicketRecord[]> {
  await store.createMilestone("Alpha");
  await store.createMilestone("Beta", "2026-12-01");
  await store.createMilestone("Gamma");
  return [
    await create(store, { milestone: "Alpha" }),
    await create(store, { milestone: "beta" }),
    await create(store, { milestone: "ALPHA" }),
    await create(store),
  ];
}

/** Each ticket's etag and update time changed when it is in `changed`, and only then. */
async function expectEdited(
  store: Store,
  before: readonly TicketRecord[],
  changed: readonly number[],
  at: number,
): Promise<void> {
  for (const ticket of before) {
    const after = await store.getTicket(ticket.id);
    const edited = changed.includes(ticket.id);
    expect({ id: ticket.id, etag: after.etag !== ticket.etag }).toEqual({
      id: ticket.id,
      etag: edited,
    });
    expect(after.updated).toBe(edited ? new Date(at).toISOString() : ticket.updated);
  }
}

export function milestoneContract(factory: StoreFactory): void {
  describe("milestones", () => {
    describe("listing", () => {
      test("a new project has none", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listMilestones()).toEqual([]);
        });
      });

      test("in order, each with its tickets and the complete ones, Backlog and Won't do included", async () => {
        await withNewStore(factory, async (store) => {
          await store.addStatus("Won't do", "complete");
          await planned(store);
          await create(store, { milestone: "Alpha", status: "Backlog" });
          await create(store, { milestone: "Alpha", status: "Done" });
          await create(store, { milestone: "Alpha", status: "Won't do" });
          await create(store, { milestone: "Beta", status: "In progress" });
          const listed = await store.listMilestones();
          expect(listed.map(({ id: _, ...rest }) => rest)).toEqual([
            { name: "Alpha", date: null, position: 0, tickets: 5, complete: 2 },
            { name: "Beta", date: "2026-12-01", position: 1, tickets: 2, complete: 0 },
            { name: "Gamma", date: null, position: 2, tickets: 0, complete: 0 },
          ]);
          expect(Object.keys(listed[0] as MilestoneRecord)).toEqual([
            "id",
            "name",
            "date",
            "position",
            "tickets",
            "complete",
          ]);
        });
      });

      test("a ticket moved to a complete status counts as complete", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          await store.updateTicket(1, { status: "Done" }, LATER);
          expect((await store.getMilestone("Alpha")).complete).toBe(1);
        });
      });
    });

    describe("getting", () => {
      test("finds the milestone by name ignoring case, letters outside ASCII included", async () => {
        await withNewStore(factory, async (store) => {
          await store.createMilestone("Über", "2026-01-31");
          await create(store, { milestone: "über", status: "Done" });
          const got = await store.getMilestone("ÜBER");
          expect({ ...got, id: 0 }).toEqual({
            id: 0,
            name: "Über",
            date: "2026-01-31",
            position: 0,
            tickets: 1,
            complete: 1,
          });
        });
      });

      test("a milestone that does not exist is not found, and the error lists the names", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const error = await rejectionOf(store.getMilestone("Delta"));
          expect([error.code, error.details]).toEqual([
            "not-found",
            { name: "Delta", milestones: ["Alpha", "Beta", "Gamma"] },
          ]);
        });
      });
    });

    describe("creating", () => {
      test("puts each new milestone last, with a new id and no tickets", async () => {
        await withNewStore(factory, async (store) => {
          const first = await store.createMilestone("Alpha");
          const second = await store.createMilestone("Beta", "2026-03-31");
          expect(first).toEqual({
            id: first.id,
            name: "Alpha",
            date: null,
            position: 0,
            tickets: 0,
            complete: 0,
          });
          expect(second).toMatchObject({ name: "Beta", date: "2026-03-31", position: 1 });
          expect(second.id).not.toBe(first.id);
        });
      });

      test("an empty date is none", async () => {
        await withNewStore(factory, async (store) => {
          expect((await store.createMilestone("Alpha", "")).date).toBeNull();
          expect((await store.createMilestone("Beta", null)).date).toBeNull();
        });
      });

      test("a date that is not a real day is refused and nothing is created", async () => {
        await withNewStore(factory, async (store) => {
          for (const date of ["2026-02-30", "2026-13-01", "2026-1-1", "tomorrow"]) {
            const error = await rejectionOf(store.createMilestone("Alpha", date));
            expect([error.code, error.details]).toEqual(["validation", { rule: "milestone-date" }]);
          }
          expect(await store.listMilestones()).toEqual([]);
        });
      });

      test("a taken name fails with name-taken, ignoring case beyond ASCII", async () => {
        await withNewStore(factory, async (store) => {
          await store.createMilestone("Über");
          for (const taken of ["Über", "über", "ÜBER"]) {
            const error = await rejectionOf(store.createMilestone(taken));
            expect([error.code, error.details]).toEqual(["name-taken", { name: "Über" }]);
          }
          expect(await names(store)).toEqual(["Über"]);
        });
      });

      test("a bad name is refused, its text is not in the message, and nothing is created", async () => {
        await withNewStore(factory, async (store) => {
          for (const name of BAD_NAMES) {
            const error = await rejectionOf(store.createMilestone(name));
            expect([error.code, error.details]).toEqual(["validation", { rule: "milestone-name" }]);
            if (name.trim() !== "") expect(error.message).not.toContain(name);
          }
          expect(await store.listMilestones()).toEqual([]);
        });
      });

      test("a deleted milestone's id is never given again", async () => {
        await withNewStore(factory, async (store) => {
          await store.createMilestone("Alpha");
          const beta = await store.createMilestone("Beta");
          await store.deleteMilestone("Beta", NOW);
          const next = await store.createMilestone("Beta");
          expect(next.id).toBeGreaterThan(beta.id);
          expect(next.position).toBe(1);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await planned(store);
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await positions(store)).toEqual([
            ["Alpha", 0],
            ["Beta", 1],
            ["Gamma", 2],
          ]);
          expect(await milestonesById(store)).toEqual({
            1: "Alpha",
            2: "Beta",
            3: "Alpha",
            4: null,
          });
        });
      });
    });

    describe("a ticket's milestone", () => {
      test("is named ignoring case and shows the milestone's own spelling", async () => {
        await withNewStore(factory, async (store) => {
          const tickets = await planned(store);
          expect(tickets.map((t) => t.milestone)).toEqual(["Alpha", "Beta", "Alpha", null]);
        });
      });

      test("an empty or null milestone on a new ticket is none", async () => {
        await withNewStore(factory, async (store) => {
          await store.createMilestone("Alpha");
          expect((await create(store, { milestone: "" })).milestone).toBeNull();
          expect((await create(store, { milestone: null })).milestone).toBeNull();
        });
      });

      test("an unknown one on create is refused with unknown-milestone and the names, creating nothing", async () => {
        await withNewStore(factory, async (store) => {
          await store.createMilestone("Alpha");
          const error = await rejectionOf(create(store, { milestone: "Beta" }));
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "unknown-milestone", name: "Beta", milestones: ["Alpha"] },
          ]);
          expect(await store.listTickets()).toEqual([]);
        });
      });

      test("an update sets, changes and clears it, each an edit", async () => {
        await withNewStore(factory, async (store) => {
          const [, , , none] = await planned(store);
          const set = await store.updateTicket(4, { milestone: "gamma" }, LATER);
          expect(set.milestone).toBe("Gamma");
          expect(set.etag).not.toBe(none?.etag);
          expect(set.updated).toBe(new Date(LATER).toISOString());
          expect((await store.updateTicket(4, { milestone: "Beta" }, LATER)).milestone).toBe(
            "Beta",
          );
          expect((await store.updateTicket(4, { milestone: null }, LATER)).milestone).toBeNull();
          await store.updateTicket(4, { milestone: "Beta" }, LATER);
          const cleared = await store.updateTicket(4, { milestone: "" }, LATER);
          expect(cleared.milestone).toBeNull();
          expect((await store.getMilestone("Beta")).tickets).toBe(1);
        });
      });

      test("an unknown one on update is refused with unknown-milestone and the ticket is unchanged", async () => {
        await withNewStore(factory, async (store) => {
          const [first] = await planned(store);
          const error = await rejectionOf(
            store.updateTicket(1, { milestone: "Delta", title: "New" }, LATER),
          );
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "unknown-milestone", name: "Delta", milestones: ["Alpha", "Beta", "Gamma"] },
          ]);
          expect(await store.getTicket(1)).toEqual(first as TicketRecord);
        });
      });

      test("filters the ticket list ignoring case, and an unknown filter is unknown-milestone", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          await store.moveTicket(3, "top");
          const ids = async (milestone: string) =>
            (await store.listTickets({ milestone })).map((t) => t.id);
          expect(await ids("ALPHA")).toEqual([3, 1]);
          expect(await ids("gamma")).toEqual([]);
          const error = await rejectionOf(store.listTickets({ milestone: "Delta" }));
          expect([error.code, error.details]).toMatchObject([
            "validation",
            { rule: "unknown-milestone" },
          ]);
        });
      });
    });

    describe("renaming", () => {
      test("every ticket in it shows the new name and is listed", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const rename = await store.renameMilestone("alpha", "First", LATER);
          expect({ ...rename, milestone: { ...rename.milestone, id: 0 } }).toEqual({
            milestone: { id: 0, name: "First", date: null, position: 0, tickets: 2, complete: 0 },
            previousName: "Alpha",
            changedTicketIds: [1, 3],
          });
          expect(await milestonesById(store)).toEqual({
            1: "First",
            2: "Beta",
            3: "First",
            4: null,
          });
          expect((await store.listTickets({ milestone: "first" })).map((t) => t.id)).toEqual([
            1, 3,
          ]);
        });
      });

      test("gives the tickets in it alone a new etag and update time, so a stale edit conflicts", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          await store.renameMilestone("Alpha", "First", LATER);
          await expectEdited(store, before, [1, 3], LATER);
          const stale = await rejectionOf(
            store.updateTicket(1, { milestone: "Beta" }, LATER, before[0]?.etag),
          );
          expect(stale.code).toBe("conflict");
        });
      });

      test("in the same millisecond as the tickets' last edit still moves updated forward", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          await store.renameMilestone("Alpha", "First", NOW);
          expect((await store.getTicket(1)).updated).toBe(new Date(NOW + 1).toISOString());
        });
      });

      test("may change only the case of its own name, which edits its tickets", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const rename = await store.renameMilestone("alpha", "ALPHA", LATER);
          expect([rename.milestone.name, rename.changedTicketIds]).toEqual(["ALPHA", [1, 3]]);
          await expectEdited(store, before, [1, 3], LATER);
        });
      });

      test("to the name it already has changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const rename = await store.renameMilestone("ALPHA", "Alpha", LATER);
          expect([rename.milestone.name, rename.changedTicketIds]).toEqual(["Alpha", []]);
          await expectEdited(store, before, [], LATER);
        });
      });

      test("to another milestone's name, in any case, is refused with name-taken and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const before = await store.listTickets();
          for (const taken of ["Beta", "BETA", "gamma"]) {
            const error = await rejectionOf(store.renameMilestone("Alpha", taken, LATER));
            expect(error.code).toBe("name-taken");
          }
          expect(await store.listTickets()).toEqual(before);
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("a bad new name is refused and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          for (const name of BAD_NAMES) {
            const error = await rejectionOf(store.renameMilestone("Alpha", name, LATER));
            expect([error.code, error.details]).toEqual(["validation", { rule: "milestone-name" }]);
          }
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("a milestone that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const error = await rejectionOf(store.renameMilestone("Delta", "Next", LATER));
          expect(error.code).toBe("not-found");
        });
      });
    });

    describe("dating", () => {
      test("sets, changes and clears the date, and its tickets do not change", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          expect((await store.setMilestoneDate("alpha", "2026-06-30")).date).toBe("2026-06-30");
          expect((await store.setMilestoneDate("Alpha", "2027-01-01")).date).toBe("2027-01-01");
          expect((await store.setMilestoneDate("Alpha", null)).date).toBeNull();
          expect((await store.setMilestoneDate("Beta", "")).date).toBeNull();
          await expectEdited(store, before, [], LATER);
        });
      });

      test("2026-02-30 is refused and the date stays", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const error = await rejectionOf(store.setMilestoneDate("Beta", "2026-02-30"));
          expect([error.code, error.details]).toEqual(["validation", { rule: "milestone-date" }]);
          expect((await store.getMilestone("Beta")).date).toBe("2026-12-01");
        });
      });

      test("a milestone that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          expect((await rejectionOf(store.setMilestoneDate("Delta", null))).code).toBe("not-found");
        });
      });
    });

    describe("moving", () => {
      test("before or after another one renumbers the order from 0 and returns it", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const moved = await store.moveMilestone("gamma", "before", "ALPHA");
          expect(moved.map((m) => [m.name, m.position])).toEqual([
            ["Gamma", 0],
            ["Alpha", 1],
            ["Beta", 2],
          ]);
          expect(moved).toEqual(await store.listMilestones());
          await store.moveMilestone("Gamma", "after", "Beta");
          expect(await positions(store)).toEqual([
            ["Alpha", 0],
            ["Beta", 1],
            ["Gamma", 2],
          ]);
        });
      });

      test("leaves the tickets as they are", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          await store.moveMilestone("Alpha", "after", "Gamma");
          await expectEdited(store, before, [], LATER);
        });
      });

      test("relative to itself or to a missing milestone is refused and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const self = await rejectionOf(store.moveMilestone("Alpha", "before", "alpha"));
          expect([self.code, self.details]).toEqual(["validation", { rule: "same-milestone" }]);
          const missing = await rejectionOf(store.moveMilestone("Alpha", "after", "Delta"));
          expect([missing.code, missing.details]).toEqual([
            "validation",
            { rule: "unknown-milestone", name: "Delta", milestones: ["Alpha", "Beta", "Gamma"] },
          ]);
          const notFound = await rejectionOf(store.moveMilestone("Delta", "after", "Delta"));
          expect(notFound.code).toBe("not-found");
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await planned(store);
          await store.moveMilestone("Beta", "before", "Alpha");
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await names(store)).toEqual(["Beta", "Alpha", "Gamma"]);
        });
      });
    });

    describe("deleting", () => {
      test("clears it from its tickets, lists them, and renumbers the rest", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const deletion = await store.deleteMilestone("ALPHA", LATER);
          expect({ ...deletion, deleted: { ...deletion.deleted, id: 0 } }).toEqual({
            deleted: { id: 0, name: "Alpha", date: null, position: 0, tickets: 2, complete: 0 },
            changedTicketIds: [1, 3],
          });
          expect(await milestonesById(store)).toEqual({ 1: null, 2: "Beta", 3: null, 4: null });
          expect(await positions(store)).toEqual([
            ["Beta", 0],
            ["Gamma", 1],
          ]);
        });
      });

      test("gives the tickets it held, and only them, a new etag and update time, and changes nothing else on them", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          await store.deleteMilestone("Alpha", LATER);
          await expectEdited(store, before, [1, 3], LATER);
          for (const ticket of before) {
            const after = await store.getTicket(ticket.id);
            expect({ ...after, milestone: ticket.milestone, etag: "", updated: "" }).toEqual({
              ...ticket,
              etag: "",
              updated: "",
            });
          }
        });
      });

      test("lets a later milestone take the name, with a new id", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const old = await store.getMilestone("Gamma");
          await store.deleteMilestone("Gamma", LATER);
          const again = await store.createMilestone("gamma");
          expect(again.id).toBeGreaterThan(old.id);
          expect([again.name, again.position, again.tickets]).toEqual(["gamma", 2, 0]);
        });
      });

      test("a milestone that does not exist is not found and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const before = await store.listTickets();
          const error = await rejectionOf(store.deleteMilestone("Delta", LATER));
          expect(error.code).toBe("not-found");
          expect(await store.listTickets()).toEqual(before);
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await planned(store);
          await store.deleteMilestone("Beta", LATER);
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await positions(store)).toEqual([
            ["Alpha", 0],
            ["Gamma", 1],
          ]);
          expect(await milestonesById(store)).toEqual({ 1: "Alpha", 2: null, 3: "Alpha", 4: null });
        });
      });
    });
  });
}
