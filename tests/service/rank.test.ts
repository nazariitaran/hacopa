import { expect, test } from "bun:test";
import {
  createTicket,
  getTicket,
  listTickets,
  moveTicket,
  updateTicket,
} from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

test("a move keeps the etag and update time, so an edit loaded before it does not conflict", async () => {
  await withProject(async (project) => {
    for (const title of ["First", "Second", "Third"]) await createTicket(project, { title });
    const loaded = await getTicket(project, 3);
    await Bun.sleep(2);
    expect(await moveTicket(project, 3, "top")).toEqual(loaded);
    expect(await moveTicket(project, 1, { after: 2 })).toEqual(await getTicket(project, 1));
    expect((await listTickets(project)).map((t) => t.id)).toEqual([3, 2, 1]);
    expect(await getTicket(project, 3)).toEqual(loaded);
    const edited = await updateTicket(project, 3, { title: "Edited" }, loaded.etag);
    expect(edited.title).toBe("Edited");
    await moveTicket(project, 3, "bottom");
    expect((await listTickets(project)).map((t) => t.id)).toEqual([2, 1, 3]);
  });
});

test("a move names the ticket it could not find", async () => {
  await withProject(async (project) => {
    await createTicket(project, { title: "Only" });
    expect((await rejectionOf(moveTicket(project, 2, "top"))).code).toBe("not-found");
    const unknown = await rejectionOf(moveTicket(project, 1, { before: 2 }));
    expect([unknown.code, unknown.details]).toEqual([
      "validation",
      { rule: "unknown-ticket", id: 2 },
    ]);
  });
});
