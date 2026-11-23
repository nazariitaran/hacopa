import { afterEach, describe, expect, test } from "bun:test";
import {
  createTicket,
  deleteTicket,
  getTicket,
  listTickets,
  updateTicket,
} from "../../../src/service/tickets.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { spread, ticketsProject } from "../tickets/helpers.tsx";
import { closeHandles, databaseHash, logLines, stampDatabase } from "./helpers.ts";

afterEach(closeHandles);

describe("changeTicketStatus", () => {
  test("puts the ticket in the status, the record the service returns in the state", async () => {
    const { app, handle, ids } = await ticketsProject(spread(3, ["To do"]));
    const id = ids[1] ?? -1;
    const changed = await app.actions.changeTicketStatus(id, "done");
    expect(changed?.status).toBe("Done");
    expect(changed).toEqual(await getTicket(handle, id));
    expect(app.getState().project?.tickets).toEqual(await listTickets(handle));
    expect(app.getState().ticketsPage.selected).toBe(id);
    expect(app.getState().notice).toBe(`ticket ${id} is now in Done`);
  });

  test("the status the ticket is in writes nothing and selects it", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { app, ids } = loaded;
    const id = ids[1] ?? -1;
    const hash = databaseHash(loaded.fixture.databasePath);
    const held = app.getState().project?.tickets.find((ticket) => ticket.id === id);
    expect(await app.actions.changeTicketStatus(id, "to do")).toBe(held);
    expect(databaseHash(loaded.fixture.databasePath)).toBe(hash);
    expect(app.getState().ticketsPage.selected).toBe(id);
  });

  test("changes sent without waiting each see the one before: Done then To do leaves it in To do", async () => {
    const { app, handle, ids } = await ticketsProject(spread(1, ["To do"]));
    const id = ids[0] ?? -1;
    const [done, todo] = await Promise.all([
      app.actions.changeTicketStatus(id, "Done"),
      app.actions.changeTicketStatus(id, "To do"),
    ]);
    expect(done?.status).toBe("Done");
    expect(todo?.status).toBe("To do");
    expect((await getTicket(handle, id)).status).toBe("To do");
    expect(app.getState().project?.tickets).toEqual(await listTickets(handle));
  });

  test("two changes to the same status sent without waiting write once", async () => {
    const { app, handle, ids } = await ticketsProject(spread(1, ["To do"]));
    const id = ids[0] ?? -1;
    const [first, second] = await Promise.all([
      app.actions.changeTicketStatus(id, "Done"),
      app.actions.changeTicketStatus(id, "Done"),
    ]);
    expect(second).toBe(first);
    expect(await getTicket(handle, id)).toEqual(first as NonNullable<typeof first>);
  });

  test("a ticket the state does not hold when its turn comes writes nothing", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { app, handle, ids } = loaded;
    const unseen = await createTicket(handle, { title: "Made elsewhere" });
    const hash = databaseHash(loaded.fixture.databasePath);
    expect(await app.actions.changeTicketStatus(unseen.id, "Done")).toBeUndefined();
    expect(databaseHash(loaded.fixture.databasePath)).toBe(hash);
    expect(await getTicket(handle, unseen.id)).toEqual(unseen);
    // Deleted by a write queued before it: the change finds no ticket and writes nothing.
    const id = ids[0] ?? -1;
    const [deleted, changed] = await Promise.all([
      app.actions.deleteTicket(id),
      app.actions.changeTicketStatus(id, "Done"),
    ]);
    expect(deleted?.deleted.id).toBe(id);
    expect(changed).toBeUndefined();
    expect(app.getState().notice).toBe(`ticket ${id} deleted`);
  });

  test("a ticket changed elsewhere keeps its status and is read again, with a notice", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { app, handle, ids } = loaded;
    const id = ids[0] ?? -1;
    const elsewhere = await updateTicket(handle, id, { title: "Renamed elsewhere" });
    expect(await app.actions.changeTicketStatus(id, "Done")).toBeUndefined();
    expect(await getTicket(handle, id)).toEqual(elsewhere);
    const held = app.getState().project?.tickets.find((ticket) => ticket.id === id);
    expect(held).toEqual(elsewhere);
    expect(held?.status).toBe("To do");
    expect(app.getState().notice).toBe(
      `ticket ${id} changed elsewhere, so its status was not changed; it now shows as saved`,
    );
    expect(app.getState().noticeKind).toBe("error");
    const logged = logLines(loaded.logText()).filter((line) => line.event === "tui.error");
    expect(logged.map((line) => line.code)).toEqual(["conflict"]);
  });

  test("a read-only state writes nothing", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const { app, ids } = loaded;
    stampDatabase(loaded.fixture.databasePath, SCHEMA_VERSION + 1);
    expect(await app.actions.refresh()).toBe(false);
    const hash = databaseHash(loaded.fixture.databasePath);
    expect(await app.actions.changeTicketStatus(ids[0] ?? -1, "Done")).toBeUndefined();
    expect(await app.actions.deleteTicket(ids[0] ?? -1)).toBeUndefined();
    expect(databaseHash(loaded.fixture.databasePath)).toBe(hash);
    expect(app.getState().project?.tickets).toHaveLength(1);
  });
});

describe("deleteTicket", () => {
  test("removes the ticket, reads the dependents again and says how many lost a dependency", async () => {
    const { app, handle, ids } = await ticketsProject([
      { title: "Target", status: "To do" },
      { title: "Other", status: "To do" },
    ]);
    const [target = -1, other = -1] = ids;
    const first = await app.actions.createTicket({ title: "One", dependsOn: [target, other] });
    const second = await app.actions.createTicket({ title: "Two", dependsOn: [target] });
    const deletion = await app.actions.deleteTicket(target);
    expect(deletion?.changedTicketIds).toEqual([first?.id ?? -1, second?.id ?? -1]);
    const tickets = app.getState().project?.tickets ?? [];
    expect(tickets).toEqual(await listTickets(handle));
    expect(tickets.map((ticket) => ticket.dependsOn)).toEqual([[], [other], []]);
    expect(app.getState().notice).toBe(`ticket ${target} deleted; 2 tickets lost a dependency`);
    expect(app.getState().ticketsPage.selected).toBe(other);
  });

  test("with no dependents, the notice only says it was deleted; one dependent is one ticket", async () => {
    const { app, ids } = await ticketsProject(spread(3, ["To do"]));
    const [first = -1, second = -1] = ids;
    await app.actions.deleteTicket(first);
    expect(app.getState().notice).toBe(`ticket ${first} deleted`);
    await app.actions.createTicket({ title: "Needs it", dependsOn: [second] });
    await app.actions.deleteTicket(second);
    expect(app.getState().notice).toBe(`ticket ${second} deleted; 1 ticket lost a dependency`);
  });

  test("closes every detail of the ticket, with its own notice, and leaves the others", async () => {
    const { app, ids } = await ticketsProject(spread(3, ["To do"]));
    const [first = -1, second = -1] = ids;
    app.actions.showPage("tickets");
    app.actions.pushTicket(second);
    app.actions.pushTicket(first);
    app.actions.pushTicket(second);
    await app.actions.deleteTicket(second);
    const screens = app.getState().screens;
    expect(screens.map((screen) => [screen.kind, screen.ticketId])).toEqual([
      ["tickets", undefined],
      ["ticket", first],
    ]);
    expect(app.getState().notice).toBe(`ticket ${second} deleted`);
  });

  test("another detail's ticket deleted elsewhere closes too, and the notice stays the delete's", async () => {
    const { app, handle, ids } = await ticketsProject(spread(3, ["To do"]));
    const [first = -1, second = -1] = ids;
    app.actions.showPage("tickets");
    app.actions.pushTicket(second);
    app.actions.pushTicket(first);
    await deleteTicket(handle, second);
    await app.actions.deleteTicket(first);
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(app.getState().notice).toBe(`ticket ${first} deleted`);
  });

  test("a ticket that is gone already fails with the service's message", async () => {
    const { app } = await ticketsProject(spread(1, ["To do"]));
    expect(await app.actions.deleteTicket(999)).toBeUndefined();
    expect(app.getState().notice).toBe("ticket 999 does not exist");
    expect(app.getState().project?.tickets).toHaveLength(1);
  });
});
