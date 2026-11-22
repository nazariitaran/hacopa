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
