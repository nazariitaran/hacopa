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

  test("gets, lists with filters, updates with an etag and deletes", async () => {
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
      expect((await deleteTicket(project, 1)).deleted.id).toBe(1);
      expect((await rejectionOf(getTicket(project, 1))).code).toBe("not-found");
    });
  });

  test("updated changes on every edit, and created never does", async () => {
    await withProject(async (project) => {
      const created = await createTicket(project, { title: "t" });
      let last = created.updated;
      for (let n = 0; n < 50; n++) {
        const ticket = await updateTicket(project, 1, { title: `t${n}` });
        expect(ticket.created).toBe(created.created);
        expect(Date.parse(ticket.updated)).toBeGreaterThan(Date.parse(last));
        last = ticket.updated;
      }
    });
  });

  test("the record is plain JSON with camelCase fields", async () => {
    await withProject(async (project) => {
      const ticket = await createTicket(project, { title: "t" });
      expect(JSON.parse(JSON.stringify(ticket))).toEqual(ticket);
      expect(Object.keys(ticket)).toEqual([
        "id",
        "title",
        "description",
        "status",
        "category",
        "tags",
        "assignee",
        "milestone",
        "dependsOn",
        "created",
        "updated",
        "etag",
      ]);
      expect(ticket.created).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
      const deletion = await deleteTicket(project, 1);
      expect(Object.keys(deletion)).toEqual(["deleted", "changedTicketIds", "changedPlanIds"]);
    });
  });
});
