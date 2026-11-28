import { describe, expect, test } from "bun:test";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  updateTicket,
} from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("dependencies through the ticket service", () => {
  test("a title and a new dependency in one update are one edit with one new etag", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "a" });
      const loaded = await createTicket(project, { title: "b" });
      const updated = await updateTicket(project, 2, { title: "c", addDeps: [1] }, loaded.etag);
      expect([updated.title, updated.dependsOn]).toEqual(["c", [1]]);
      expect(updated.etag).not.toBe(loaded.etag);
      const stale = await rejectionOf(updateTicket(project, 2, { removeDeps: [1] }, loaded.etag));
      expect(stale.code).toBe("conflict");
    });
  });

  test("a cycle is refused with its path", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "a" });
      await createTicket(project, { title: "b", dependsOn: [1] });
      await createTicket(project, { title: "c", dependsOn: [2] });
      const error = await rejectionOf(updateTicket(project, 1, { dependsOn: [3] }));
      expect([error.code, error.details]).toEqual([
        "validation",
        { rule: "cycle", id: 1, path: [1, 3, 2, 1] },
      ]);
    });
  });

  test("with 3 and 4 depending on 1, deleting 1 empties their dependsOn and lists 3 and 4", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "1" });
      await createTicket(project, { title: "2" });
      const three = await createTicket(project, { title: "3", dependsOn: [1] });
      await createTicket(project, { title: "4", dependsOn: [1] });
      const deletion = await deleteTicket(project, 1);
      expect(deletion.changedTicketIds).toEqual([3, 4]);
      expect((await listTickets(project)).map((t) => [t.id, t.dependsOn])).toEqual([
        [2, []],
        [3, []],
        [4, []],
      ]);
      expect((await getTicket(project, 3)).etag).not.toBe(three.etag);
    });
  });
});

describe("what a ticket blocks, written from its side", () => {
  /** Tickets 1, 2 and 3, with 3 depending on 2. */
  async function three(project: Parameters<Parameters<typeof withProject>[0]>[0]) {
    await createTicket(project, { title: "a" });
    await createTicket(project, { title: "b" });
    await createTicket(project, { title: "c", dependsOn: [2] });
    return listTickets(project);
  }

  test("each named ticket gains or loses the dependency and a new etag; the ticket itself stays", async () => {
    await withProject(async (project) => {
      const [one, two, three_] = await three(project);
      const saved = await updateTicket(
        project,
        2,
        { addBlocks: [1], removeBlocks: [3] },
        two?.etag,
      );
      expect([saved.etag, saved.updated]).toEqual([two?.etag ?? "", two?.updated ?? ""]);
      const [first, , third] = await listTickets(project);
      expect([first?.dependsOn, third?.dependsOn]).toEqual([[2], []]);
      expect(first?.etag).not.toBe(one?.etag);
      expect(third?.etag).not.toBe(three_?.etag);
    });
  });

  test("adding what is there already, or removing what is not, touches nothing", async () => {
    await withProject(async (project) => {
      const before = await three(project);
      await updateTicket(project, 2, { addBlocks: [3], removeBlocks: [1] });
      expect(await listTickets(project)).toEqual(before);
    });
  });

  test("a stale etag is a conflict, though only other tickets would change", async () => {
    await withProject(async (project) => {
      const [, two] = await three(project);
      await updateTicket(project, 2, { title: "renamed" });
      const before = await listTickets(project);
      const error = await rejectionOf(updateTicket(project, 2, { addBlocks: [1] }, two?.etag));
      expect(error.code).toBe("conflict");
      expect(await listTickets(project)).toEqual(before);
    });
  });

  test("a new ticket can block others", async () => {
    await withProject(async (project) => {
      await three(project);
      const created = await createTicket(project, { title: "d", dependsOn: [1], blocks: [2] });
      expect(created.dependsOn).toEqual([1]);
      expect((await getTicket(project, 2)).dependsOn).toEqual([created.id]);
    });
  });

  test.each([
    [{ addBlocks: [2] }, 3, "blocks-cycle"],
    [{ addBlocks: [3] }, 3, "self-block"],
    [{ addBlocks: [9] }, 3, "unknown-blocked"],
    [{ title: "x", dependsOn: [1], addBlocks: [1] }, 2, "cycle"],
  ])("%j on ticket %i is refused as %s, and nothing is written", async (change, id, rule) => {
    await withProject(async (project) => {
      const before = await three(project);
      const error = await rejectionOf(updateTicket(project, id, change));
      expect([error.code, error.details.rule]).toEqual(["validation", rule]);
      expect(await listTickets(project)).toEqual(before);
    });
  });

  test("a new ticket blocking the id it is about to get is refused as unknown", async () => {
    await withProject(async (project) => {
      const before = await three(project);
      const error = await rejectionOf(createTicket(project, { title: "d", blocks: [4] }));
      expect([error.code, error.details.rule]).toEqual(["validation", "unknown-blocked"]);
      expect(await listTickets(project)).toEqual(before);
    });
  });

  test("one write can turn a dependency around", async () => {
    await withProject(async (project) => {
      await three(project);
      await updateTicket(project, 2, { dependsOn: [3], removeBlocks: [3] });
      const [, second, third] = await listTickets(project);
      expect([second?.dependsOn, third?.dependsOn]).toEqual([[3], []]);
    });
  });

  test("a new ticket whose two lists close a cycle is not created", async () => {
    await withProject(async (project) => {
      const before = await three(project);
      const error = await rejectionOf(
        createTicket(project, { title: "d", dependsOn: [3], blocks: [2] }),
      );
      expect(error.code).toBe("validation");
      expect(await listTickets(project)).toEqual(before);
    });
  });
});
