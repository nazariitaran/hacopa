import { describe, expect, test } from "bun:test";
import { changedDependencies } from "../../../src/core/dependencies.ts";
import { type ErrorDetails, HacopaError } from "../../../src/core/errors.ts";
import type { TicketChange, TicketRecord } from "../../../src/core/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { hasCycle, isCycleOf, withDependencies } from "../../fixtures/dependencies.ts";
import { generator } from "../../fixtures/tickets.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 22, 9, 30);

async function createTickets(store: Store, count: number): Promise<TicketRecord[]> {
  const tickets: TicketRecord[] = [];
  for (let n = 1; n <= count; n++) tickets.push(await store.createTicket({ title: `t${n}` }, NOW));
  return tickets;
}

async function graph(store: Store): Promise<Map<number, readonly number[]>> {
  return new Map((await store.listTickets()).map((t) => [t.id, t.dependsOn]));
}

async function graphRecords(store: Store): Promise<Map<number, TicketRecord>> {
  return new Map((await store.listTickets()).map((t) => [t.id, t]));
}

export function dependencyContract(factory: StoreFactory): void {
  describe("dependencies", () => {
    test("a new ticket can depend on tickets that exist, kept as a sorted set", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 3);
        const ticket = await store.createTicket({ title: "t4", dependsOn: [3, 1, 3] }, NOW);
        expect(ticket.dependsOn).toEqual([1, 3]);
        expect((await store.getTicket(4)).dependsOn).toEqual([1, 3]);
      });
    });

    test("a new ticket that depends on an unknown id is refused, and nothing is created", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 2);
        const error = await rejectionOf(store.createTicket({ title: "t", dependsOn: [2, 9] }, NOW));
        expect([error.code, error.message, error.details]).toEqual([
          "validation",
          "cannot depend on ticket 9: it does not exist",
          { rule: "unknown-dependency", ids: [9] },
        ]);
        expect((await store.listTickets()).map((t) => t.id)).toEqual([1, 2]);
      });
    });

    test("an update sets, adds and removes dependencies, and removing an absent one does nothing", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 5);
        const set = await store.updateTicket(1, { dependsOn: [4, 2] }, NOW);
        expect(set.dependsOn).toEqual([2, 4]);
        expect((await store.updateTicket(1, { addDeps: [3] }, NOW)).dependsOn).toEqual([2, 3, 4]);
        expect((await store.updateTicket(1, { removeDeps: [2, 5] }, NOW)).dependsOn).toEqual([
          3, 4,
        ]);
        const both = await store.updateTicket(1, { title: "x", addDeps: [5] }, NOW);
        expect([both.title, both.dependsOn]).toEqual(["x", [3, 4, 5]]);
        expect((await store.updateTicket(1, { dependsOn: [] }, NOW)).dependsOn).toEqual([]);
      });
    });

    test("a change of dependencies gives that ticket alone a new etag and update time", async () => {
      await withNewStore(factory, async (store) => {
        const [first, second] = await createTickets(store, 2);
        const later = NOW + 60_000;
        const changed = await store.updateTicket(1, { addDeps: [2] }, later, first?.etag);
        expect(changed.etag).not.toBe(first?.etag);
        expect(changed.updated).toBe(new Date(later).toISOString());
        expect(await store.getTicket(2)).toEqual(second as TicketRecord);
        const stale = await rejectionOf(
          store.updateTicket(1, { removeDeps: [2] }, NOW, first?.etag),
        );
        expect(stale.code).toBe("conflict");
        expect((await store.getTicket(1)).dependsOn).toEqual([2]);
      });
    });

    const refusals: [
      string,
      Record<number, number[]>,
      number,
      TicketChange,
      string,
      ErrorDetails,
    ][] = [
      [
        "an unknown id",
        {},
        1,
        { addDeps: [7] },
        "cannot depend on ticket 7: it does not exist",
        { rule: "unknown-dependency", ids: [7] },
      ],
      [
        "a self-reference",
        {},
        2,
        { dependsOn: [1, 2] },
        "ticket 2 cannot depend on itself",
        { rule: "self-dependency", id: 2 },
      ],
      [
        "a two-ticket cycle",
        { 1: [2] },
        2,
        { addDeps: [1] },
        "ticket 2 cannot depend on ticket 1: it would make the cycle 2 -> 1 -> 2",
        { rule: "cycle", id: 2, path: [2, 1, 2] },
      ],
      [
        "a three-ticket cycle",
        { 1: [2], 2: [3] },
        3,
        { addDeps: [1] },
        "ticket 3 cannot depend on ticket 1: it would make the cycle 3 -> 1 -> 2 -> 3",
        { rule: "cycle", id: 3, path: [3, 1, 2, 3] },
      ],
    ];
    for (const [name, stored, ticket, change, message, details] of refusals) {
      test(`${name} is refused with validation, naming the ids, and changes nothing`, async () => {
        await withNewStore(factory, async (store) => {
          await createTickets(store, 3);
          for (const [id, dependsOn] of Object.entries(stored)) {
            await store.updateTicket(Number(id), { dependsOn }, NOW);
          }
          const before = await store.listTickets();
          const error = await rejectionOf(
            store.updateTicket(ticket, { title: "x", ...change }, NOW + 1),
          );
          expect([error.code, error.message, error.details]).toEqual([
            "validation",
            message,
            details,
          ]);
          expect(await store.listTickets()).toEqual(before);
        });
      });
    }

    test("a ticket that does not exist is not found before its dependencies are checked", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 1);
        const error = await rejectionOf(store.updateTicket(5, { addDeps: [5] }, NOW));
        expect(error.code).toBe("not-found");
      });
    });

    test("deleting ticket 1, which 3 and 4 depend on, empties their dependsOn and lists them", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 4);
        await store.updateTicket(4, { addDeps: [1] }, NOW);
        await store.updateTicket(3, { addDeps: [1] }, NOW);
        const deletion = await store.deleteTicket(1, NOW);
        expect([deletion.deleted.id, deletion.changedTicketIds]).toEqual([1, [3, 4]]);
        expect((await store.listTickets()).map((t) => [t.id, t.dependsOn])).toEqual([
          [2, []],
          [3, []],
          [4, []],
        ]);
      });
    });

    test("deleting a ticket gives its dependents alone a new etag and update time, and keeps their other dependencies", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 5);
        await store.updateTicket(3, { dependsOn: [1] }, NOW);
        await store.updateTicket(4, { dependsOn: [1, 2] }, NOW);
        await store.updateTicket(5, { dependsOn: [2] }, NOW);
        const before = await graphRecords(store);
        const later = NOW + 60_000;
        expect((await store.deleteTicket(1, later)).changedTicketIds).toEqual([3, 4]);
        const after = await graphRecords(store);
        expect([...after.values()].map((t) => [t.id, t.dependsOn])).toEqual([
          [2, []],
          [3, []],
          [4, [2]],
          [5, [2]],
        ]);
        for (const id of [3, 4]) {
          expect(after.get(id)?.etag).not.toBe(before.get(id)?.etag);
          expect(after.get(id)?.updated).toBe(new Date(later).toISOString());
        }
        for (const id of [2, 5]) expect(after.get(id)).toEqual(before.get(id) as TicketRecord);
      });
    });

    test("a stale update of dependencies is a conflict, even when they name a ticket deleted since", async () => {
      await withNewStore(factory, async (store) => {
        await createTickets(store, 2);
        const loaded = await store.updateTicket(2, { dependsOn: [1] }, NOW);
        await store.deleteTicket(1, NOW);
        const current = await store.getTicket(2);
        const error = await rejectionOf(
          store.updateTicket(2, { dependsOn: [1] }, NOW, loaded.etag),
        );
        expect([error.code, error.details]).toEqual([
          "conflict",
          { id: 2, ifEtag: loaded.etag, etag: current.etag },
        ]);
        expect(await store.getTicket(2)).toEqual(current);
      });
    });

    test("last when the project is opened again", async () => {
      const [project, ticket] = await withNewStore(factory, async (store, project) => {
        await createTickets(store, 3);
        return [project, await store.updateTicket(3, { dependsOn: [1, 2] }, NOW)];
      });
      await withOpenedStore(factory, project.id, async (store) => {
        expect(await store.getTicket(3)).toEqual(ticket);
      });
    });

    test("300 random changes get the reference check's answer, and the stored graph never has a cycle", async () => {
      await withNewStore(factory, async (store) => {
        const tickets = 10;
        await createTickets(store, tickets);
        const random = generator(11);
        const pick = (n: number) => 1 + Math.floor(random() * n);
        let model = await graph(store);
        const outcomes = new Map<string, number>();
        for (let step = 0; step < 300; step++) {
          const ticket = pick(tickets);
          const roll = random();
          const change: TicketChange =
            roll < 0.7
              ? { addDeps: [pick(tickets + 1)] }
              : roll < 0.9
                ? { removeDeps: [pick(tickets)] }
                : { dependsOn: [pick(tickets), pick(tickets)] };
          const dependsOn = changedDependencies(model.get(ticket) ?? [], change) ?? [];
          const candidate = withDependencies(model, ticket, dependsOn);
          const expected = dependsOn.includes(ticket)
            ? "self-dependency"
            : dependsOn.some((id) => !model.has(id))
              ? "unknown-dependency"
              : hasCycle(candidate)
                ? "cycle"
                : "accepted";
          let outcome = "accepted";
          try {
            await store.updateTicket(ticket, change, NOW);
          } catch (error) {
            if (!(error instanceof HacopaError)) throw error;
            expect(error.code).toBe("validation");
            outcome = String(error.details.rule);
            if (outcome === "cycle") {
              expect(isCycleOf(candidate, ticket, error.details.path as number[])).toBe(true);
            }
          }
          expect({ step, outcome }).toEqual({ step, outcome: expected });
          outcomes.set(outcome, (outcomes.get(outcome) ?? 0) + 1);
          if (outcome === "accepted") model = candidate;
          const stored = await graph(store);
          expect(stored).toEqual(model);
          expect(hasCycle(stored)).toBe(false);
        }
        for (const outcome of ["accepted", "cycle", "self-dependency", "unknown-dependency"]) {
          expect({ outcome, seen: (outcomes.get(outcome) ?? 0) > 0 }).toEqual({
            outcome,
            seen: true,
          });
        }
      });
    });
  });
}
