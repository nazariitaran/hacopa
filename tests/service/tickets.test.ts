import { describe, expect, test } from "bun:test";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  moveTicket,
  updateTicket,
} from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the ticket service", () => {
  test("creates a ticket now, in the starting status, at the end of the order", async () => {
    await withProject(async (project) => {
      await createTicket(project, { title: "First" });
      const before = Date.now();
      const ticket = await createTicket(project, { title: "Second", tags: ["cli"] });
      const after = Date.now();
      expect(ticket.status).toBe("To do");
      expect(ticket.created).toBe(ticket.updated);
      expect(Date.parse(ticket.created)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(ticket.created)).toBeLessThanOrEqual(after);
      expect((await listTickets(project)).map((t) => t.id)).toEqual([1, 2]);
    });
  });

  test("gets, lists with filters, updates with an etag, moves and deletes", async () => {
    await withProject(async (project) => {
      const loaded = await createTicket(project, { title: "First", tags: ["cli"] });
      await createTicket(project, { title: "Second", status: "done" });
      expect(await getTicket(project, 1)).toEqual(loaded);
      expect((await listTickets(project, { category: "complete" })).map((t) => t.id)).toEqual([2]);
      const updated = await updateTicket(project, 1, { assignee: "ada" }, loaded.etag);
      expect([updated.assignee, updated.created]).toEqual(["ada", loaded.created]);
      const stale = await rejectionOf(updateTicket(project, 1, { title: "x" }, loaded.etag));
      expect(stale.code).toBe("conflict");
      expect((await updateTicket(project, 1, { title: "x" })).title).toBe("x");
      expect(await moveTicket(project, 2, "top")).toEqual(await getTicket(project, 2));
      expect((await listTickets(project)).map((t) => t.id)).toEqual([2, 1]);
      expect((await deleteTicket(project, 1)).deleted.id).toBe(1);
      expect((await rejectionOf(getTicket(project, 1))).code).toBe("not-found");
    });
  });
});
