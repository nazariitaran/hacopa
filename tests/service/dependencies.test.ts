import { describe, expect, test } from "bun:test";
import { createTicket, getTicket, listTickets, updateTicket } from "../../src/service/tickets.ts";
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
});

describe("what a ticket blocks, written from its side", () => {
  /** Tickets 1, 2 and 3, with 3 depending on 2. */
  async function three(project: Parameters<Parameters<typeof withProject>[0]>[0]) {
    await createTicket(project, { title: "a" });
    await createTicket(project, { title: "b" });
    await createTicket(project, { title: "c", dependsOn: [2] });
    return listTickets(project);
  }

  test("a new ticket can block others", async () => {
    await withProject(async (project) => {
      await three(project);
      const created = await createTicket(project, { title: "d", dependsOn: [1], blocks: [2] });
      expect(created.dependsOn).toEqual([1]);
      expect((await getTicket(project, 2)).dependsOn).toEqual([created.id]);
    });
  });

  test("a dependency and a block on the same ticket are refused as a cycle, and nothing is written", async () => {
    await withProject(async (project) => {
      const before = await three(project);
      const error = await rejectionOf(
        updateTicket(project, 2, { title: "x", dependsOn: [1], addBlocks: [1] }),
      );
      expect([error.code, error.details.rule]).toEqual(["validation", "cycle"]);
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
