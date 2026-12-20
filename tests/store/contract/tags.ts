import { describe, expect, test } from "bun:test";
import type { NewTicket, TicketRecord } from "../../../src/core/entities/ticket.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 22, 9, 30);
const LATER = NOW + 60_000;
/** One blank name and one with a control character; `tests/core` tries every rule. */
const BAD_NAMES = ["  ", "Esc\u001b[31m"];

function create(store: Store, ticket: Partial<NewTicket> = {}): Promise<TicketRecord> {
  return store.createTicket({ title: "A ticket", ...ticket }, NOW);
}

/** Tickets 1 and 3 have cli, 2 has tui, 3 has docs too, 4 has none. */
async function tagged(store: Store): Promise<TicketRecord[]> {
  return [
    await create(store, { tags: ["cli"] }),
    await create(store, { tags: ["tui"] }),
    await create(store, { tags: ["docs", "CLI"] }),
    await create(store),
  ];
}

async function tagsById(store: Store): Promise<Record<number, readonly string[]>> {
  return Object.fromEntries((await store.listTickets()).map((t) => [t.id, t.tags]));
}

export function tagContract(factory: StoreFactory): void {
  describe("tags", () => {
    describe("listing", () => {
      test("a new project has none", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listTags()).toEqual([]);
        });
      });

      test("every tag with its ticket count, sorted by name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          await create(store, { tags: ["Bug", "über"] });
          expect(await store.listTags()).toEqual([
            { name: "Bug", tickets: 1 },
            { name: "cli", tickets: 2 },
            { name: "docs", tickets: 1 },
            { name: "tui", tickets: 1 },
            { name: "über", tickets: 1 },
          ]);
        });
      });
    });

    describe("renaming", () => {
      test("every ticket that has the tag shows the new name, and the old name matches nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const rename = await store.renameTag("cli", "tools", LATER);
          expect(rename).toEqual({
            tag: { name: "tools", tickets: 2 },
            previousName: "cli",
            changedTicketIds: [1, 3],
            changedPlanIds: [],
          });
          expect(await tagsById(store)).toEqual({
            1: ["tools"],
            2: ["tui"],
            3: ["docs", "tools"],
            4: [],
          });
          expect((await store.listTickets({ tag: "cli" })).map((t) => t.id)).toEqual([]);
          expect((await store.listTickets({ tag: "TOOLS" })).map((t) => t.id)).toEqual([1, 3]);
        });
      });

      test("gives the tickets that have the tag alone a new etag and update time", async () => {
        await withNewStore(factory, async (store) => {
          const before = await tagged(store);
          await store.renameTag("CLI", "tools", LATER);
          for (const ticket of before) {
            const after = await store.getTicket(ticket.id);
            const changed = ticket.id === 1 || ticket.id === 3;
            expect(after.etag !== ticket.etag).toBe(changed);
            expect(after.updated).toBe(changed ? new Date(LATER).toISOString() : ticket.updated);
          }
        });
      });

      test("in the same millisecond as the tickets' last edit still moves updated forward", async () => {
        await withNewStore(factory, async (store) => {
          const before = await tagged(store);
          await store.renameTag("cli", "tools", NOW);
          for (const id of [1, 3]) {
            const after = await store.getTicket(id);
            expect(after.updated).toBe(new Date(NOW + 1).toISOString());
            expect(after.etag).not.toBe(before[id - 1]?.etag);
          }
        });
      });

      test("finds the tag ignoring case, letters outside ASCII included", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { tags: ["Über"] });
          expect((await store.renameTag("ÜBER", "next", LATER)).tag.name).toBe("next");
        });
      });

      test("to a name another tag has in another case outside ASCII is refused with name-taken", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { tags: ["über", "cli"] });
          const before = await store.listTickets();
          const error = await rejectionOf(store.renameTag("cli", "ÜBER", LATER));
          expect([error.code, error.details]).toEqual(["name-taken", { name: "über" }]);
          expect(await store.listTickets()).toEqual(before);
        });
      });

      test("may change only the case of the tag's own name", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const rename = await store.renameTag("cli", "CLI", LATER);
          expect(rename).toEqual({
            tag: { name: "CLI", tickets: 2 },
            previousName: "cli",
            changedTicketIds: [1, 3],
            changedPlanIds: [],
          });
          expect((await store.getTicket(1)).tags).toEqual(["CLI"]);
        });
      });

      test("to the name it already has changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const [first] = await tagged(store);
          const rename = await store.renameTag("CLI", "cli", LATER);
          expect(rename).toEqual({
            tag: { name: "cli", tickets: 2 },
            previousName: "cli",
            changedTicketIds: [],
            changedPlanIds: [],
          });
          expect(await store.getTicket(1)).toEqual(first as TicketRecord);
        });
      });

      test("to a name another tag has, in any case, is refused with name-taken and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const before = await store.listTickets();
          for (const taken of ["tui", "TUI", "Docs"]) {
            const error = await rejectionOf(store.renameTag("cli", taken, LATER));
            expect(error.code).toBe("name-taken");
            expect(error.details).toEqual({ name: taken.toLowerCase() });
          }
          expect(await store.listTickets()).toEqual(before);
        });
      });

      test("a tag that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const error = await rejectionOf(store.renameTag("nope", "next", LATER));
          expect([error.code, error.details]).toEqual(["not-found", { name: "nope" }]);
        });
      });

      test("a bad new name is refused, its text is not in the message, and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const before = await store.listTickets();
          for (const name of BAD_NAMES) {
            const error = await rejectionOf(store.renameTag("cli", name, LATER));
            expect([error.code, error.details]).toEqual(["validation", { rule: "tag-name" }]);
            if (name.trim() !== "") expect(error.message).not.toContain(name);
          }
          expect(await store.listTickets()).toEqual(before);
        });
      });

      test("lasts when the project is opened again", async () => {
        const project = await withNewStore(factory, async (store, project) => {
          await tagged(store);
          await store.renameTag("cli", "tools", LATER);
          return project;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect((await store.listTags()).map((t) => t.name)).toEqual(["docs", "tools", "tui"]);
        });
      });
    });

    describe("deleting", () => {
      test("takes the tag off every ticket that has it and lists them", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const deletion = await store.deleteTag("CLI", LATER);
          expect(deletion).toEqual({
            deleted: { name: "cli", tickets: 2 },
            changedTicketIds: [1, 3],
          });
          expect(await tagsById(store)).toEqual({ 1: [], 2: ["tui"], 3: ["docs"], 4: [] });
          expect((await store.listTags()).map((t) => t.name)).toEqual(["docs", "tui"]);
        });
      });

      test("in the same millisecond as the tickets' last edit still moves updated forward", async () => {
        await withNewStore(factory, async (store) => {
          const before = await tagged(store);
          await store.deleteTag("cli", NOW);
          for (const id of [1, 3]) {
            const after = await store.getTicket(id);
            expect(after.updated).toBe(new Date(NOW + 1).toISOString());
            expect(after.etag).not.toBe(before[id - 1]?.etag);
          }
        });
      });

      test("gives the tickets that had the tag alone a new etag and update time", async () => {
        await withNewStore(factory, async (store) => {
          const before = await tagged(store);
          await store.deleteTag("cli", LATER);
          for (const ticket of before) {
            const after = await store.getTicket(ticket.id);
            const changed = ticket.id === 1 || ticket.id === 3;
            expect(after.etag !== ticket.etag).toBe(changed);
            expect(after.updated).toBe(changed ? new Date(LATER).toISOString() : ticket.updated);
          }
        });
      });

      test("lets a later ticket create the tag again with a new spelling", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          await store.deleteTag("cli", LATER);
          expect((await create(store, { tags: ["CLI"] })).tags).toEqual(["CLI"]);
        });
      });

      test("a tag that does not exist is not found and nothing changes", async () => {
        await withNewStore(factory, async (store) => {
          await tagged(store);
          const before = await store.listTickets();
          const error = await rejectionOf(store.deleteTag("nope", LATER));
          expect([error.code, error.details]).toEqual(["not-found", { name: "nope" }]);
          expect(await store.listTickets()).toEqual(before);
        });
      });
    });
  });
}
