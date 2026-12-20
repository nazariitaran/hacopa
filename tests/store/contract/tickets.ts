import { describe, expect, test } from "bun:test";
import {
  matchingTickets,
  type NewTicket,
  type TicketRecord,
} from "../../../src/core/entities/ticket.ts";
import { ETAG_PATTERN } from "../../../src/core/etag.ts";
import { isoTime } from "../../../src/core/time.ts";
import type { Store } from "../../../src/store/store.ts";
import { rejectionOf, withNewStore, withOpenedStore } from "./helpers.ts";
import type { StoreFactory } from "./index.ts";

const NOW = Date.UTC(2026, 10, 22, 9, 30);
const STATUS_NAMES = ["Backlog", "To do", "In progress", "Done"];
/** One blank name and one with a control character; `tests/core` tries every rule. */
const BAD_NAMES = ["  ", "Esc\u001b[31m"];

function create(store: Store, ticket: Partial<NewTicket> = {}, now = NOW): Promise<TicketRecord> {
  return store.createTicket({ title: "A ticket", ...ticket }, now);
}

async function ids(store: Store, filter?: Parameters<Store["listTickets"]>[0]): Promise<number[]> {
  return (await store.listTickets(filter)).map((t) => t.id);
}

export function ticketContract(factory: StoreFactory): void {
  describe("tickets", () => {
    describe("creating", () => {
      test("gives ids 1, 2, 3, and after 3 is deleted the next one is 4", async () => {
        await withNewStore(factory, async (store) => {
          const first = [await create(store), await create(store), await create(store)];
          expect(first.map((t) => t.id)).toEqual([1, 2, 3]);
          await store.deleteTicket(3, NOW);
          expect((await create(store)).id).toBe(4);
        });
      });

      test("returns the whole record, in the starting status, with no description", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await create(store, { title: "Fix the parser" });
          expect(ticket).toEqual({
            id: 1,
            title: "Fix the parser",
            description: null,
            status: "To do",
            category: "unstarted",
            tags: [],
            assignee: null,
            milestone: null,
            dependsOn: [],
            created: isoTime(NOW),
            updated: isoTime(NOW),
            etag: ticket.etag,
          });
          expect(ticket.etag).toMatch(ETAG_PATTERN);
          expect(await store.getTicket(1)).toEqual(ticket);
        });
      });

      test("an empty description or assignee is none", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await create(store, { description: "", assignee: "" });
          expect([ticket.description, ticket.assignee]).toEqual([null, null]);
        });
      });

      test("keeps the description, the assignee and the tags it is given", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await create(store, {
            description: "Body\nline 2\n",
            assignee: "ada",
            tags: ["tui", "CLI"],
          });
          expect(await store.getTicket(ticket.id)).toMatchObject({
            description: "Body\nline 2\n",
            assignee: "ada",
            tags: ["CLI", "tui"],
          });
        });
      });

      test("in the status it names, ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await create(store, { status: "in PROGRESS" });
          expect([ticket.status, ticket.category]).toEqual(["In progress", "started"]);
        });
      });

      test("without a status, in the starting status after it changes", async () => {
        await withNewStore(factory, async (store) => {
          await store.setStartingStatus("Backlog");
          expect((await create(store)).status).toBe("Backlog");
        });
      });

      test("an unknown status is refused with the valid names, and nothing is created", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(create(store, { status: "Review", tags: ["cli"] }));
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "unknown-status", name: "Review", statuses: STATUS_NAMES },
          ]);
          expect(await store.listTickets()).toEqual([]);
          expect((await create(store)).id).toBe(1);
        });
      });

      test("a bad title, tag or assignee is refused and its text is not in the message", async () => {
        await withNewStore(factory, async (store) => {
          const cases: [Partial<NewTicket>, string][] = [
            ...BAD_NAMES.map((title): [Partial<NewTicket>, string] => [{ title }, "ticket-title"]),
            ...BAD_NAMES.map((tag): [Partial<NewTicket>, string] => [{ tags: [tag] }, "tag-name"]),
            ...BAD_NAMES.filter((name) => name !== "").map(
              (assignee): [Partial<NewTicket>, string] => [{ assignee }, "assignee"],
            ),
          ];
          for (const [ticket, rule] of cases) {
            const error = await rejectionOf(create(store, ticket));
            expect([ticket, error.code, error.details]).toEqual([ticket, "validation", { rule }]);
            for (const value of [ticket.title, ticket.assignee, ...(ticket.tags ?? [])]) {
              if (typeof value === "string" && value.trim() !== "") {
                expect(error.message).not.toContain(value);
              }
            }
          }
          expect(await store.listTickets()).toEqual([]);
        });
      });

      test("lasts when the project is opened again", async () => {
        const [project, ticket] = await withNewStore(factory, async (store, project) => {
          return [project, await create(store, { tags: ["cli"] })] as const;
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await store.getTicket(ticket.id)).toEqual(ticket);
        });
      });
    });

    describe("tags", () => {
      test("are a set: a repeated tag, in any case, is kept once with its first spelling", async () => {
        await withNewStore(factory, async (store) => {
          expect((await create(store, { tags: ["cli", "CLI", "Cli"] })).tags).toEqual(["cli"]);
        });
      });

      test("come back sorted by name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          const ticket = await create(store, { tags: ["tui", "Docs", "cli", "Bug"] });
          expect(ticket.tags).toEqual(["Bug", "cli", "Docs", "tui"]);
        });
      });

      test("two tickets tagged cli share one tag, which goes when the second loses it by an update", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { tags: ["cli"] });
          // A second spelling naming the same tag shows the tag's first spelling.
          expect((await create(store, { tags: ["CLI"] })).tags).toEqual(["cli"]);
          await store.updateTicket(1, { removeTags: ["cli"] }, NOW);
          expect((await store.getTicket(2)).tags).toEqual(["cli"]);
          await store.updateTicket(2, { tags: [] }, NOW);
          // The tag is gone, so a new one takes the new spelling.
          expect((await create(store, { tags: ["CLI"] })).tags).toEqual(["CLI"]);
        });
      });

      test("a tag goes when the last ticket that has it is deleted", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { tags: ["cli"] });
          await create(store, { tags: ["cli"] });
          await store.deleteTicket(1, NOW);
          expect((await create(store, { tags: ["CLI"] })).tags).toEqual(["cli"]);
          await store.deleteTicket(2, NOW);
          await store.deleteTicket(3, NOW);
          expect((await create(store, { tags: ["CLI"] })).tags).toEqual(["CLI"]);
        });
      });

      test("letters outside ASCII are compared ignoring case too", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { tags: ["Über"] });
          expect((await create(store, { tags: ["über", "ÜBER"] })).tags).toEqual(["Über"]);
          expect((await store.updateTicket(1, { addTags: ["über"] }, NOW)).tags).toEqual(["Über"]);
          expect((await store.updateTicket(1, { removeTags: ["über"] }, NOW)).tags).toEqual([]);
          expect(await ids(store, { tag: "ÜBER" })).toEqual([2]);
          expect(
            (await create(store, { tags: ["zebra", "über", "Éclair", "apple"] })).tags,
          ).toEqual(["apple", "zebra", "Éclair", "Über"]);
        });
      });
    });

    describe("getting", () => {
      test("a ticket that does not exist is not found, by id", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          for (const id of [2, 0, -1, 1.5]) {
            const error = await rejectionOf(store.getTicket(id));
            expect([error.code, error.details]).toEqual(["not-found", { id }]);
          }
        });
      });
    });

    describe("listing", () => {
      async function seeded(store: Store): Promise<void> {
        await store.addStatus("Won't do", "complete");
        await create(store, { status: "To do", tags: ["cli"], assignee: "ada" });
        await create(store, { status: "In progress", tags: ["cli", "tui"], assignee: "Grace" });
        await create(store, { status: "Done", tags: ["tui"] });
        await create(store, { status: "Won't do", assignee: "ADA" });
        await create(store, { status: "Backlog", tags: ["CLI"] });
      }

      test("with no filter, lists every ticket in the order they were created", async () => {
        await withNewStore(factory, async (store) => {
          expect(await store.listTickets()).toEqual([]);
          await seeded(store);
          expect(await ids(store)).toEqual([1, 2, 3, 4, 5]);
          const listed = await store.listTickets();
          for (const ticket of listed) expect(await store.getTicket(ticket.id)).toEqual(ticket);
        });
      });

      test("by status, by name ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          expect(await ids(store, { status: "to do" })).toEqual([1]);
          expect(await ids(store, { status: "WON'T DO" })).toEqual([4]);
        });
      });

      test("by an unknown status is refused with the valid names", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.listTickets({ status: "Review" }));
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "unknown-status", name: "Review", statuses: STATUS_NAMES },
          ]);
        });
      });

      test("by category", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          expect(await ids(store, { category: "complete" })).toEqual([3, 4]);
          expect(await ids(store, { category: "backlog" })).toEqual([5]);
          expect(await ids(store, { category: "started" })).toEqual([2]);
          expect(await ids(store, { category: "unstarted" })).toEqual([1]);
        });
      });

      test("by an unknown category is refused with the four categories", async () => {
        await withNewStore(factory, async (store) => {
          const error = await rejectionOf(store.listTickets({ category: "Done" }));
          expect([error.code, error.details]).toEqual([
            "validation",
            {
              rule: "unknown-category",
              category: "Done",
              categories: ["backlog", "unstarted", "started", "complete"],
            },
          ]);
        });
      });

      test("by tag, ignoring case; a tag no ticket has matches nothing", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          expect(await ids(store, { tag: "Cli" })).toEqual([1, 2, 5]);
          expect(await ids(store, { tag: "tui" })).toEqual([2, 3]);
          expect(await ids(store, { tag: "docs" })).toEqual([]);
        });
      });

      test("by assignee, ignoring case", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          expect(await ids(store, { assignee: "ada" })).toEqual([1, 4]);
          expect(await ids(store, { assignee: "grace" })).toEqual([2]);
          expect(await ids(store, { assignee: "ad" })).toEqual([]);
          expect(await ids(store, { assignee: "" })).toEqual([]);
        });
      });

      test("by assignee or tag, ignoring the case of letters outside ASCII", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { assignee: "Élodie", tags: ["Über"] });
          await create(store, { assignee: "elodie", tags: ["uber"] });
          expect(await ids(store, { assignee: "élodie" })).toEqual([1]);
          expect(await ids(store, { assignee: "ÉLODIE" })).toEqual([1]);
          expect(await ids(store, { tag: "über" })).toEqual([1]);
          expect(await ids(store, { tag: "UBER" })).toEqual([2]);
        });
      });

      test("with several filters, lists the tickets that match all of them", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          expect(await ids(store, { tag: "cli", assignee: "ADA" })).toEqual([1]);
          expect(await ids(store, { tag: "tui", category: "started" })).toEqual([2]);
          expect(await ids(store, { status: "Done", tag: "cli" })).toEqual([]);
          expect(
            await ids(store, {
              status: "to do",
              category: "unstarted",
              tag: "cli",
              assignee: "ada",
            }),
          ).toEqual([1]);
        });
      });

      test("a filtered list holds the whole list's records that match, in rank order", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await store.createMilestone("v1");
          await store.updateTicket(2, { milestone: "V1", dependsOn: [1, 3] }, NOW);
          await store.updateTicket(5, { milestone: "v1", addBlocks: [4] }, NOW);
          await store.moveTicket(5, "top");
          await store.moveTicket(1, { after: 4 });
          const all = await store.listTickets();
          expect(all.map((t) => t.id)).toEqual([5, 2, 3, 4, 1]);
          const filters = [
            { tag: "cli" },
            { milestone: "v1" },
            { category: "complete" },
            { assignee: "Ada" },
            { status: "won't do", assignee: "ada" },
            { milestone: "V1", tag: "CLI", category: "started" },
          ];
          for (const filter of filters) {
            expect(await store.listTickets(filter)).toEqual(matchingTickets(all, filter));
          }
        });
      });

      test("an updated or deleted ticket keeps its place in the order", async () => {
        await withNewStore(factory, async (store) => {
          await seeded(store);
          await store.updateTicket(2, { title: "Renamed", status: "Done" }, NOW);
          await store.deleteTicket(3, NOW);
          expect(await ids(store)).toEqual([1, 2, 4, 5]);
          await create(store);
          expect(await ids(store)).toEqual([1, 2, 4, 5, 6]);
        });
      });
    });

    describe("updating", () => {
      test("changes only the fields it names, and gives a new etag", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store, {
            description: "Body",
            tags: ["cli"],
            assignee: "ada",
          });
          const after = await store.updateTicket(1, { title: "New title" }, NOW + 1000);
          expect(after).toEqual({
            ...before,
            title: "New title",
            updated: isoTime(NOW + 1000),
            etag: after.etag,
          });
          expect(after.etag).toMatch(ETAG_PATTERN);
          expect(after.etag).not.toBe(before.etag);
          expect(await store.getTicket(1)).toEqual(after);
        });
      });

      test("sets each field", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          await store.updateTicket(1, { description: "Body\nline 2" }, NOW);
          await store.updateTicket(1, { status: "done" }, NOW);
          await store.updateTicket(1, { assignee: "grace" }, NOW);
          await store.updateTicket(1, { tags: ["tui", "cli"] }, NOW);
          expect(await store.getTicket(1)).toMatchObject({
            description: "Body\nline 2",
            status: "Done",
            category: "complete",
            assignee: "grace",
            tags: ["cli", "tui"],
          });
        });
      });

      test("an empty or null description or assignee clears it", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { description: "Body", assignee: "ada" });
          const emptied = await store.updateTicket(1, { description: "", assignee: "" }, NOW);
          expect([emptied.description, emptied.assignee]).toEqual([null, null]);
          await store.updateTicket(1, { description: "Body", assignee: "ada" }, NOW);
          const nulled = await store.updateTicket(1, { description: null, assignee: null }, NOW);
          expect([nulled.description, nulled.assignee]).toEqual([null, null]);
        });
      });

      test("adds and removes tags ignoring case, after replacing the set", async () => {
        await withNewStore(factory, async (store) => {
          await create(store, { tags: ["cli", "tui"] });
          expect((await store.updateTicket(1, { addTags: ["Docs", "CLI"] }, NOW)).tags).toEqual([
            "cli",
            "Docs",
            "tui",
          ]);
          expect((await store.updateTicket(1, { removeTags: ["TUI", "gone"] }, NOW)).tags).toEqual([
            "cli",
            "Docs",
          ]);
          const replaced = await store.updateTicket(
            1,
            { tags: ["a", "b"], addTags: ["c"], removeTags: ["B"] },
            NOW,
          );
          expect(replaced.tags).toEqual(["a", "c"]);
        });
      });

      test("keeps created, and moves updated forward on every edit, even within one millisecond", async () => {
        await withNewStore(factory, async (store) => {
          const created = await create(store);
          let last = created;
          for (const now of [NOW, NOW, NOW + 5, NOW - 1000, NOW + 5000]) {
            const next = await store.updateTicket(1, { title: `At ${now}` }, now);
            expect(next.created).toBe(created.created);
            expect(Date.parse(next.updated)).toBeGreaterThan(Date.parse(last.updated));
            last = next;
          }
          expect(last.updated).toBe(isoTime(NOW + 5000));
        });
      });

      test("over 500 edits, every etag is 6 letters or digits and differs from the one before", async () => {
        await withNewStore(factory, async (store) => {
          let etag = (await create(store)).etag;
          for (let n = 0; n < 500; n++) {
            const next = (await store.updateTicket(1, { title: `Edit ${n}` }, NOW, etag)).etag;
            if (!ETAG_PATTERN.test(next) || next === etag) {
              expect({ edit: n, etag: next }).toEqual({ edit: n, etag: `not ${etag}` });
            }
            etag = next;
          }
          expect((await store.getTicket(1)).etag).toBe(etag);
        });
      });

      test("with the current etag succeeds and returns a new one", async () => {
        await withNewStore(factory, async (store) => {
          const loaded = await create(store);
          const updated = await store.updateTicket(1, { title: "Second" }, NOW, loaded.etag);
          expect(updated.title).toBe("Second");
          expect(updated.etag).not.toBe(loaded.etag);
        });
      });

      test("with a stale etag fails with conflict and leaves the ticket unchanged", async () => {
        await withNewStore(factory, async (store) => {
          const loaded = await create(store, { tags: ["cli"] });
          const current = await store.updateTicket(1, { title: "Second" }, NOW, loaded.etag);
          const error = await rejectionOf(
            store.updateTicket(
              1,
              { title: "Third", tags: ["tui"], status: "Done" },
              NOW + 1000,
              loaded.etag,
            ),
          );
          expect([error.code, error.details]).toEqual([
            "conflict",
            { id: 1, ifEtag: loaded.etag, etag: current.etag },
          ]);
          expect(await store.getTicket(1)).toEqual(current);
        });
      });

      test("an etag that is not 6 letters or digits is refused", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          for (const etag of ["", "abc", "abcdefg", "ab-cd!"]) {
            const error = await rejectionOf(store.updateTicket(1, { title: "t" }, NOW, etag));
            expect([error.code, error.details]).toEqual(["validation", { rule: "etag" }]);
          }
        });
      });

      test("an unknown status is refused with the valid names and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store, { tags: ["cli"] });
          const error = await rejectionOf(
            store.updateTicket(1, { title: "New", status: "Review", tags: [] }, NOW),
          );
          expect([error.code, error.details]).toEqual([
            "validation",
            { rule: "unknown-status", name: "Review", statuses: STATUS_NAMES },
          ]);
          expect(await store.getTicket(1)).toEqual(before);
        });
      });

      test("a bad value, or no field at all, is refused and changes nothing", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store);
          const cases: [Parameters<Store["updateTicket"]>[1], string][] = [
            [{}, "empty-update"],
            [{ title: "" }, "ticket-title"],
            [{ title: "a\nb" }, "ticket-title"],
            [{ assignee: "a\tb" }, "assignee"],
            [{ addTags: [" "] }, "tag-name"],
          ];
          for (const [change, rule] of cases) {
            const error = await rejectionOf(store.updateTicket(1, change, NOW));
            expect([change, error.code, error.details]).toEqual([change, "validation", { rule }]);
          }
          expect(await store.getTicket(1)).toEqual(before);
        });
      });

      test("a ticket that does not exist is not found, with or without an etag", async () => {
        await withNewStore(factory, async (store) => {
          for (const ifEtag of [undefined, "aB3dE9"]) {
            const error = await rejectionOf(store.updateTicket(7, { title: "t" }, NOW, ifEtag));
            expect([error.code, error.details]).toEqual(["not-found", { id: 7 }]);
          }
        });
      });

      test("lasts when the project is opened again", async () => {
        const [project, ticket] = await withNewStore(factory, async (store, project) => {
          await create(store);
          return [project, await store.updateTicket(1, { title: "Kept", tags: ["cli"] }, NOW)];
        });
        await withOpenedStore(factory, project.id, async (store) => {
          expect(await store.getTicket(1)).toEqual(ticket);
        });
      });
    });

    describe("deleting", () => {
      test("returns the deleted ticket, and it is gone", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          const ticket = await create(store, { tags: ["cli"] });
          expect(await store.deleteTicket(2, NOW)).toEqual({
            deleted: ticket,
            changedTicketIds: [],
          });
          expect((await rejectionOf(store.getTicket(2))).code).toBe("not-found");
          expect(await ids(store)).toEqual([1]);
        });
      });

      test("a ticket that does not exist is not found", async () => {
        await withNewStore(factory, async (store) => {
          await create(store);
          await store.deleteTicket(1, NOW);
          const error = await rejectionOf(store.deleteTicket(1, NOW));
          expect([error.code, error.details]).toEqual(["not-found", { id: 1 }]);
        });
      });
    });

    describe("with statuses", () => {
      test("a ticket stays in its status when the status is renamed", async () => {
        await withNewStore(factory, async (store) => {
          const before = await create(store, { status: "In progress" });
          await store.renameStatus("In progress", "Doing");
          const after = await store.getTicket(1);
          expect([after.status, after.category]).toEqual(["Doing", "started"]);
          expect(await ids(store, { status: "doing" })).toEqual([1]);
          expect(after.etag).toBe(before.etag);
        });
      });

      for (const moveTo of [undefined, "To do"]) {
        test(`removing a status that holds 3 tickets moves them all to ${moveTo ?? "Backlog"} and lists them`, async () => {
          await withNewStore(factory, async (store) => {
            await create(store, { status: "Done" });
            const moving = [
              await create(store, { status: "In progress" }),
              await create(store, { status: "In progress" }),
              await create(store, { status: "In progress" }),
            ];
            await create(store, { status: "Done" });
            const removal = await store.removeStatus("In progress", NOW, moveTo);
            expect(removal.movedTicketIds).toEqual([2, 3, 4]);
            expect(await ids(store, { status: moveTo ?? "Backlog" })).toEqual([2, 3, 4]);
            for (const before of moving) {
              const after = await store.getTicket(before.id);
              expect(after.status).toBe(moveTo ?? "Backlog");
              expect(after.etag).not.toBe(before.etag);
              expect(Date.parse(after.updated)).toBeGreaterThan(Date.parse(before.updated));
            }
            expect(await ids(store, { status: "Done" })).toEqual([1, 5]);
          });
        });
      }
    });
  });
}
