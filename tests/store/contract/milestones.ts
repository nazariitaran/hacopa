import { describe, expect, test } from "bun:test";
import type { MilestoneRecord, MilestoneRename } from "../../../src/core/milestone.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 25, 9, 30);
const LATER = NOW + 60_000;
/** One blank name and one with a control character; `tests/core` tries every rule. */
const BAD_NAMES = ["  ", "Esc\u001b[31m"];

function create(store: Store, ticket: Partial<NewTicket> = {}): Promise<TicketRecord> {
  return store.createTicket({ title: "A ticket", ...ticket }, NOW);
}

function rename(
  store: Store,
  id: number,
  newName: string,
  now = LATER,
  ifEtag?: string,
): Promise<MilestoneRename> {
  return store.updateMilestone(id, { name: newName }, now, ifEtag);
}

async function setDate(
  store: Store,
  id: number,
  date: string | null,
  ifEtag?: string,
): Promise<MilestoneRecord> {
  return (await store.updateMilestone(id, { date }, LATER, ifEtag)).milestone;
}

async function etags(store: Store): Promise<string[]> {
  return (await store.listMilestones()).map((m) => m.etag);
}

async function names(store: Store): Promise<string[]> {
  return (await store.listMilestones()).map((m) => m.name);
}

async function positions(store: Store): Promise<[string, number][]> {
  return (await store.listMilestones()).map((m) => [m.name, m.position]);
}

async function idOf(store: Store, name: string): Promise<number> {
  const milestone = (await store.listMilestones()).find((m) => m.name === name);
  if (milestone === undefined) throw new Error(`no milestone is named ${name}`);
  return milestone.id;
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
          expect(listed.map(({ id: _, etag: _etag, ...rest }) => rest)).toEqual([
            { name: "Alpha", description: null, date: null, position: 0, tickets: 5, complete: 2 },
            {
              name: "Beta",
              description: null,
              date: "2026-12-01",
              position: 1,
              tickets: 2,
              complete: 0,
            },
            { name: "Gamma", description: null, date: null, position: 2, tickets: 0, complete: 0 },
          ]);
          expect(new Set(Object.keys(listed[0] as MilestoneRecord))).toEqual(
            new Set([
              "id",
              "name",
              "description",
              "date",
              "position",
              "tickets",
              "complete",
              "etag",
            ]),
          );
        });
      });

      test("a ticket moved to a complete status counts as complete", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          await store.updateTicket(1, { status: "Done" }, LATER);
          expect((await store.getMilestone(await idOf(store, "Alpha"))).complete).toBe(1);
        });
      });
    });

    describe("getting", () => {
      test("finds the milestone by id", async () => {
        await withNewStore(factory, async (store) => {
          const created = await store.createMilestone("Über", "2026-01-31");
          await create(store, { milestone: "über", status: "Done" });
          const got = await store.getMilestone(created.id);
          expect(got).toEqual({
            id: created.id,
            name: "Über",
            description: null,
            date: "2026-01-31",
            position: 0,
            tickets: 1,
            complete: 1,
            etag: got.etag,
          });
        });
      });

      test("an id no milestone has is not found", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const error = await rejectionOf(store.getMilestone(9));
          expect([error.code, error.details, error.message]).toEqual([
            "not-found",
            { id: 9 },
            "milestone 9 does not exist",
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
            description: null,
            date: null,
            position: 0,
            tickets: 0,
            complete: 0,
            etag: first.etag,
          });
          expect(first.etag).toMatch(/^[A-Za-z0-9]{6}$/);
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
          await store.deleteMilestone(beta.id, NOW);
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
          expect((await store.getMilestone(await idOf(store, "Beta"))).tickets).toBe(1);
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
          const renamed = await rename(store, await idOf(store, "Alpha"), "First");
          expect({ ...renamed, milestone: { ...renamed.milestone, id: 0, etag: "" } }).toEqual({
            milestone: {
              id: 0,
              name: "First",
              description: null,
              date: null,
              position: 0,
              tickets: 2,
              complete: 0,
              etag: "",
            },
            previousName: "Alpha",
            changedTicketIds: [1, 3],
            changedPlanIds: [],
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
          await rename(store, await idOf(store, "Alpha"), "First");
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
          await rename(store, await idOf(store, "Alpha"), "First", NOW);
          expect((await store.getTicket(1)).updated).toBe(new Date(NOW + 1).toISOString());
        });
      });

      test("may change only the case of its own name, which edits its tickets", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const renamed = await rename(store, await idOf(store, "Alpha"), "ALPHA", LATER);
          expect([renamed.milestone.name, renamed.changedTicketIds]).toEqual(["ALPHA", [1, 3]]);
          await expectEdited(store, before, [1, 3], LATER);
        });
      });

      test("to the name it already has changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const renamed = await rename(store, await idOf(store, "Alpha"), "Alpha", LATER);
          expect([renamed.milestone.name, renamed.changedTicketIds]).toEqual(["Alpha", []]);
          await expectEdited(store, before, [], LATER);
        });
      });

      test("to another milestone's name, in any case, is refused with name-taken and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          const before = await store.listTickets();
          for (const taken of ["Beta", "BETA", "gamma"]) {
            const error = await rejectionOf(rename(store, alpha, taken));
            expect(error.code).toBe("name-taken");
          }
          expect(await store.listTickets()).toEqual(before);
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("a bad new name is refused and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          for (const name of BAD_NAMES) {
            const error = await rejectionOf(rename(store, alpha, name));
            expect([error.code, error.details]).toEqual(["validation", { rule: "milestone-name" }]);
          }
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("a milestone that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const error = await rejectionOf(rename(store, 9, "Next"));
          expect([error.code, error.details]).toEqual(["not-found", { id: 9 }]);
        });
      });
    });

    describe("dating", () => {
      test("sets, changes and clears the date, and its tickets do not change", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const alpha = await idOf(store, "Alpha");
          expect((await setDate(store, alpha, "2026-06-30")).date).toBe("2026-06-30");
          expect((await setDate(store, alpha, "2027-01-01")).date).toBe("2027-01-01");
          expect((await setDate(store, alpha, null)).date).toBeNull();
          expect((await setDate(store, await idOf(store, "Beta"), "")).date).toBeNull();
          await expectEdited(store, before, [], LATER);
        });
      });

      test("2026-02-30 is refused and the date stays", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const beta = await idOf(store, "Beta");
          const error = await rejectionOf(setDate(store, beta, "2026-02-30"));
          expect([error.code, error.details]).toEqual(["validation", { rule: "milestone-date" }]);
          expect((await store.getMilestone(beta)).date).toBe("2026-12-01");
        });
      });

      test("a milestone that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          expect((await rejectionOf(setDate(store, 9, null))).code).toBe("not-found");
        });
      });
    });

    describe("describing", () => {
      test("a new milestone takes a description, and an empty one is none", async () => {
        await withNewStore(factory, async (store) => {
          const described = await store.createMilestone("Alpha", null, "# Goal\n\nShip it.");
          expect(described.description).toBe("# Goal\n\nShip it.");
          expect((await store.createMilestone("Beta", null, "")).description).toBeNull();
          expect((await store.createMilestone("Gamma")).description).toBeNull();
          expect((await store.getMilestone(described.id)).description).toBe("# Goal\n\nShip it.");
        });
      });

      test("sets, changes and clears the description with a new etag each, and its tickets and plans do not change", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const listing = await store.createPlan({
            name: "P",
            include: { milestones: ["Alpha"] },
          });
          const alpha = await idOf(store, "Alpha");
          const seen = [(await store.getMilestone(alpha)).etag];
          for (const description of ["One", "Two\n\n- item", "", "Again", null]) {
            const { milestone } = await store.updateMilestone(alpha, { description }, LATER);
            expect(milestone.description).toBe(description === "" ? null : description);
            seen.push(milestone.etag);
          }
          expect(new Set(seen).size).toBe(seen.length);
          await expectEdited(store, before, [], LATER);
          expect((await store.getPlan(listing.id)).plan.etag).toBe(listing.etag);
        });
      });

      test("a description as stored writes nothing but still checks the etag", async () => {
        await withNewStore(factory, async (store) => {
          const { id, etag } = await store.createMilestone("Alpha", null, "Same");

          const same = await store.updateMilestone(id, { description: "Same" }, LATER, etag);
          expect(same.milestone.etag).toBe(etag);
          const stale = await rejectionOf(
            store.updateMilestone(id, { description: "Same" }, LATER, "AAAAAA"),
          );
          expect(stale.code).toBe("conflict");
        });
      });

      test("a stale etag fails with conflict and writes no field", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const { id, etag } = await store.getMilestone(await idOf(store, "Alpha"));
          await setDate(store, id, "2027-01-01");
          const error = await rejectionOf(
            store.updateMilestone(id, { name: "First", description: "New" }, LATER, etag),
          );
          expect(error.code).toBe("conflict");
          const after = await store.getMilestone(id);
          expect([after.name, after.description]).toEqual(["Alpha", null]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await store.createMilestone("Alpha", null, "Kept");
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect((await store.getMilestone(await idOf(store, "Alpha"))).description).toBe("Kept");
        });
      });
    });

    describe("etags", () => {
      test("a rename, a change of case and a date change each give the milestone a new etag", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          const seen = [(await store.getMilestone(alpha)).etag];
          seen.push((await rename(store, alpha, "First")).milestone.etag);
          seen.push((await rename(store, alpha, "FIRST")).milestone.etag);
          seen.push((await setDate(store, alpha, "2027-01-01")).etag);
          seen.push((await setDate(store, alpha, null)).etag);
          expect(new Set(seen).size).toBe(seen.length);
          expect((await store.getMilestone(alpha)).etag).toBe(seen.at(-1) as string);
        });
      });

      test("a move, a write that keeps both fields, and writes to tickets and other milestones change none", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const before = await etags(store);
          await store.moveMilestone(await idOf(store, "Alpha"), "after", "Gamma");
          const betaId = await idOf(store, "Beta");
          await rename(store, betaId, "Beta");
          await setDate(store, betaId, "2026-12-01");
          await store.updateMilestone(
            await idOf(store, "Gamma"),
            { name: "Gamma", date: "" },
            LATER,
          );
          await store.updateTicket(1, { milestone: "Gamma" }, LATER);
          await create(store, { milestone: "Beta" });
          const delta = await store.createMilestone("Delta");
          await store.deleteMilestone(delta.id, LATER);
          const byName = async () =>
            Object.fromEntries((await store.listMilestones()).map((m) => [m.name, m.etag]));
          const [alpha, beta, gamma] = before;
          expect(await byName()).toEqual({
            Alpha: alpha ?? "",
            Beta: beta ?? "",
            Gamma: gamma ?? "",
          });
        });
      });

      test("an update sets the name and the date in one write, with one new etag, and edits its tickets", async () => {
        await withNewStore(factory, async (store) => {
          const before = await planned(store);
          const loaded = await store.getMilestone(await idOf(store, "Alpha"));
          const update = await store.updateMilestone(
            loaded.id,
            { name: "First", date: "2027-02-01" },
            LATER,
            loaded.etag,
          );
          expect(update).toMatchObject({
            milestone: { id: loaded.id, name: "First", date: "2027-02-01" },
            previousName: "Alpha",
            changedTicketIds: [1, 3],
          });
          expect(update.milestone.etag).not.toBe(loaded.etag);
          expect(await store.getMilestone(loaded.id)).toEqual(update.milestone);
          await expectEdited(store, before, [1, 3], LATER);
        });
      });

      test("a current etag is taken by a rename and a date change alike", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const loaded = await store.getMilestone(await idOf(store, "Beta"));
          const renamed = await rename(store, loaded.id, "Second", LATER, loaded.etag);
          const dated = await setDate(store, loaded.id, "2027-03-01", renamed.milestone.etag);
          expect([dated.name, dated.date]).toEqual(["Second", "2027-03-01"]);
        });
      });

      test("a stale etag fails with conflict and writes nothing, even when the change keeps both fields", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          const stale = (await store.getMilestone(alpha)).etag;
          await setDate(store, alpha, "2026-11-30");
          const current = await store.getMilestone(alpha);
          const milestones = await store.listMilestones();
          const tickets = await store.listTickets();
          for (const write of [
            () => rename(store, alpha, "First", LATER, stale),
            () => setDate(store, alpha, "2027-01-01", stale),
            () => store.updateMilestone(alpha, { name: "First", date: null }, LATER, stale),
            () => rename(store, alpha, "Alpha", LATER, stale),
            () => setDate(store, alpha, "2026-11-30", stale),
            () => store.updateMilestone(alpha, {}, LATER, stale),
          ]) {
            const error = await rejectionOf(write());
            expect([error.code, error.details]).toEqual([
              "conflict",
              { id: current.id, ifEtag: stale, etag: current.etag },
            ]);
          }
          expect(await store.listMilestones()).toEqual(milestones);
          expect(await store.listTickets()).toEqual(tickets);
        });
      });

      test("a stale etag is a conflict even when the new name is now another milestone's", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          const stale = (await store.getMilestone(alpha)).etag;
          await rename(store, alpha, "First");
          await store.createMilestone("Alpha");
          const milestones = await store.listMilestones();
          for (const write of [
            () => store.updateMilestone(alpha, { name: "Alpha", date: "2027-01-01" }, LATER, stale),
            () => rename(store, alpha, "alpha", LATER, stale),
          ]) {
            expect((await rejectionOf(write())).code).toBe("conflict");
          }
          expect(await store.listMilestones()).toEqual(milestones);
        });
      });

      test("a malformed etag is refused with the rule etag", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const error = await rejectionOf(
            rename(store, await idOf(store, "Alpha"), "First", LATER, "nope"),
          );
          expect([error.code, error.details]).toEqual(["validation", { rule: "etag" }]);
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("an update refused for its date or its name writes neither field", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          const milestones = await store.listMilestones();
          const badDate = await rejectionOf(
            store.updateMilestone(alpha, { name: "First", date: "2026-02-30" }, LATER),
          );
          expect(badDate.details).toEqual({ rule: "milestone-date" });
          const taken = await rejectionOf(
            store.updateMilestone(alpha, { name: "beta", date: "2027-01-01" }, LATER),
          );
          expect(taken.code).toBe("name-taken");
          expect(await store.listMilestones()).toEqual(milestones);
        });
      });

      test("lasts when the project is opened again", async () => {
        let before: string[] = [];
        const project = await withNewStore(factory, async (store, project) => {
          await planned(store);
          await rename(store, await idOf(store, "Alpha"), "First");
          before = await etags(store);
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await etags(store)).toEqual(before);
        });
      });
    });

    describe("moving", () => {
      test("before or after another one renumbers the order from 0 and returns it", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const moved = await store.moveMilestone(await idOf(store, "Gamma"), "before", "ALPHA");
          expect(moved.map((m) => [m.name, m.position])).toEqual([
            ["Gamma", 0],
            ["Alpha", 1],
            ["Beta", 2],
          ]);
          expect(moved).toEqual(await store.listMilestones());
          await store.moveMilestone(await idOf(store, "Gamma"), "after", "Beta");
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
          await store.moveMilestone(await idOf(store, "Alpha"), "after", "Gamma");
          await expectEdited(store, before, [], LATER);
        });
      });

      test("relative to itself or to a missing milestone is refused and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const alpha = await idOf(store, "Alpha");
          const self = await rejectionOf(store.moveMilestone(alpha, "before", "alpha"));
          expect([self.code, self.details]).toEqual(["validation", { rule: "same-milestone" }]);
          const missing = await rejectionOf(store.moveMilestone(alpha, "after", "Delta"));
          expect([missing.code, missing.details]).toEqual([
            "validation",
            { rule: "unknown-milestone", name: "Delta", milestones: ["Alpha", "Beta", "Gamma"] },
          ]);
          const notFound = await rejectionOf(store.moveMilestone(9, "after", "Delta"));
          expect([notFound.code, notFound.details]).toEqual(["not-found", { id: 9 }]);
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("the anchor may be an id, and one no milestone has is unknown-milestone", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const [alpha, gamma] = [await idOf(store, "Alpha"), await idOf(store, "Gamma")];
          await store.moveMilestone(gamma, "before", alpha);
          expect(await names(store)).toEqual(["Gamma", "Alpha", "Beta"]);
          const self = await rejectionOf(store.moveMilestone(gamma, "after", gamma));
          expect([self.code, self.details]).toEqual(["validation", { rule: "same-milestone" }]);
          const missing = await rejectionOf(store.moveMilestone(gamma, "after", 9));
          expect([missing.code, missing.details]).toEqual([
            "validation",
            { rule: "unknown-milestone", id: 9, milestones: ["Gamma", "Alpha", "Beta"] },
          ]);
          expect(await names(store)).toEqual(["Gamma", "Alpha", "Beta"]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await planned(store);
          await store.moveMilestone(await idOf(store, "Beta"), "before", "Alpha");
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
          const deletion = await store.deleteMilestone(await idOf(store, "Alpha"), LATER);
          expect({ ...deletion, deleted: { ...deletion.deleted, id: 0, etag: "" } }).toEqual({
            deleted: {
              id: 0,
              name: "Alpha",
              description: null,
              date: null,
              position: 0,
              tickets: 2,
              complete: 0,
              etag: "",
            },
            changedTicketIds: [1, 3],
            changedPlanIds: [],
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
          await store.deleteMilestone(await idOf(store, "Alpha"), LATER);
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
          const old = await store.getMilestone(await idOf(store, "Gamma"));
          await store.deleteMilestone(old.id, LATER);
          const again = await store.createMilestone("gamma");
          expect(again.id).toBeGreaterThan(old.id);
          expect([again.name, again.position, again.tickets]).toEqual(["gamma", 2, 0]);
        });
      });

      test("a milestone that does not exist is not found and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await planned(store);
          const before = await store.listTickets();
          const error = await rejectionOf(store.deleteMilestone(9, LATER));
          expect([error.code, error.details]).toEqual(["not-found", { id: 9 }]);
          expect(await store.listTickets()).toEqual(before);
          expect(await names(store)).toEqual(["Alpha", "Beta", "Gamma"]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await planned(store);
          await store.deleteMilestone(await idOf(store, "Beta"), LATER);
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
