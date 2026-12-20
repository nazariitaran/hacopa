import { describe, expect, test } from "bun:test";
import type { TicketPlace } from "../../../src/core/entities/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 22, 9, 30);

async function withTickets(
  factory: StoreFactory,
  count: number,
  use: (store: Store) => Promise<void>,
): Promise<void> {
  await withNewStore(factory, async (store) => {
    for (let n = 1; n <= count; n++) await store.createTicket({ title: `Ticket ${n}` }, NOW + n);
    await use(store);
  });
}

async function order(store: Store): Promise<number[]> {
  return (await store.listTickets()).map((t) => t.id);
}

export function rankContract(factory: StoreFactory): void {
  describe("moving tickets", () => {
    const cases: [TicketPlace, number, number[]][] = [
      ["top", 4, [4, 1, 2, 3, 5]],
      ["bottom", 2, [1, 3, 4, 5, 2]],
      [{ before: 2 }, 5, [1, 5, 2, 3, 4]],
      [{ after: 2 }, 5, [1, 2, 5, 3, 4]],
      [{ before: 1 }, 3, [3, 1, 2, 4, 5]],
      [{ after: 5 }, 3, [1, 2, 4, 5, 3]],
      [{ after: 1 }, 4, [1, 4, 2, 3, 5]],
    ];
    for (const [place, id, expected] of cases) {
      test(`ticket ${id} to ${JSON.stringify(place)} gives ${expected.join(", ")}`, async () => {
        await withTickets(factory, 5, async (store) => {
          await store.moveTicket(id, place);
          expect(await order(store)).toEqual(expected);
        });
      });
    }

    test("returns the moved ticket, with its etag and update time as they were and no rank", async () => {
      await withTickets(factory, 3, async (store) => {
        const before = await store.getTicket(3);
        const moved = await store.moveTicket(3, "top");
        expect(moved).toEqual(before);
        expect(Object.keys(moved)).not.toContain("rank");
        expect(await store.listTickets()).toContainEqual(before);
      });
    });

    test("a ticket already in its place stays, and so does every other", async () => {
      await withTickets(factory, 4, async (store) => {
        const before = await store.listTickets();
        for (const [id, place] of [
          [1, "top"],
          [4, "bottom"],
          [2, { after: 1 }],
          [2, { before: 3 }],
        ] as [number, TicketPlace][]) {
          expect(await store.moveTicket(id, place)).toEqual(await store.getTicket(id));
        }
        expect(await store.listTickets()).toEqual(before);
      });
    });

    test("a list filtered by status follows the new order too", async () => {
      await withTickets(factory, 4, async (store) => {
        await store.updateTicket(1, { status: "Done" }, NOW);
        await store.updateTicket(3, { status: "Done" }, NOW);
        await store.moveTicket(3, { before: 1 });
        expect((await store.listTickets({ status: "Done" })).map((t) => t.id)).toEqual([3, 1]);
      });
    });

    test("next to itself is refused, and nothing moves", async () => {
      await withTickets(factory, 3, async (store) => {
        for (const place of [{ before: 2 }, { after: 2 }]) {
          const error = await rejectionOf(store.moveTicket(2, place));
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "same-ticket", id: 2 },
          ]);
        }
        expect(await order(store)).toEqual([1, 2, 3]);
      });
    });

    test("next to a ticket that does not exist is refused, naming it", async () => {
      await withTickets(factory, 3, async (store) => {
        await store.deleteTicket(3, NOW);
        for (const anchor of [3, 99, 0, -1, 1.5]) {
          for (const place of [{ before: anchor }, { after: anchor }]) {
            const error = await rejectionOf(store.moveTicket(1, place));
            expect([error.code, error.details]).toEqual([
              "validation",
              { rule: "unknown-ticket", id: anchor },
            ]);
          }
        }
        expect(await order(store)).toEqual([1, 2]);
      });
    });

    test("a moved ticket that does not exist is not found, before any rule of its place", async () => {
      await withTickets(factory, 2, async (store) => {
        for (const id of [3, 0, -1, 1.5]) {
          const places: TicketPlace[] = [
            "top",
            "bottom",
            { before: 1 },
            { before: id },
            { after: id },
          ];
          for (const place of places) {
            const error = await rejectionOf(store.moveTicket(id, place));
            expect([error.code, error.details]).toEqual(["not-found", { id }]);
          }
        }
      });
    });

    test("the only ticket moves nowhere", async () => {
      await withTickets(factory, 1, async (store) => {
        await store.moveTicket(1, "top");
        await store.moveTicket(1, "bottom");
        expect(await order(store)).toEqual([1]);
      });
    });

    test("a new ticket goes after a ticket moved to the bottom", async () => {
      await withTickets(factory, 3, async (store) => {
        await store.moveTicket(1, "bottom");
        await store.createTicket({ title: "New" }, NOW);
        expect(await order(store)).toEqual([2, 3, 1, 4]);
      });
    });

    test("the order lasts when the project is opened again", async () => {
      const id = await withNewStore(factory, async (store, project) => {
        for (let n = 1; n <= 3; n++) await store.createTicket({ title: `Ticket ${n}` }, NOW);
        await store.moveTicket(3, "top");
        await store.moveTicket(1, { before: 2 });
        return project.id;
      });
      await withOpenedStore(factory, id, async (store) => {
        expect(await order(store)).toEqual([3, 1, 2]);
      });
    });
  });
}
