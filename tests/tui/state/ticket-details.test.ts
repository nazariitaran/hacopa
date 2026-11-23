import { afterEach, describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { deleteTicket } from "../../../src/service/tickets.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { closeHandles, loadedApp } from "./helpers.ts";

afterEach(closeHandles);

function stack(app: AppStore): (string | number)[] {
  return app.getState().screens.map((screen) => screen.ticketId ?? screen.kind);
}

describe("ticket details on the stack", () => {
  test("pushTicket pushes a detail naming its ticket", async () => {
    const { app } = await loadedApp();
    app.actions.showPage("tickets");
    const pushed = app.actions.pushTicket(2);
    expect(pushed).toMatchObject({ kind: "ticket", ticketId: 2 });
    expect(app.getState().screens.at(-1)).toBe(pushed);
    expect(stack(app)).toEqual(["tickets", 2]);
  });

  test("a refresh closes the details of deleted tickets, wherever they stand, and says so", async () => {
    const { app, handle } = await loadedApp();
    app.actions.showPage("tickets");
    app.actions.pushTicket(1);
    app.actions.pushTicket(2);
    app.actions.pushTicket(3);
    app.actions.pushScreen("help");
    await deleteTicket(handle, 1);
    await deleteTicket(handle, 3);
    expect(await app.actions.refresh()).toBe(true);
    expect(stack(app)).toEqual(["tickets", 2, "help"]);
    expect(app.getState().notice).toBe("tickets 1, 3 were deleted");
    expect(app.getState().noticeKind).toBe("info");
  });

  test("a refresh that leaves every detail's ticket changes neither the stack nor the notice", async () => {
    const { app } = await loadedApp();
    app.actions.showPage("tickets");
    app.actions.pushTicket(1);
    const before = app.getState().screens;
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().screens).toBe(before);
    expect(app.getState().notice).toBeNull();
  });

  test("an error notice the same refresh brings stays: the deleted ticket does not replace it", async () => {
    const { app, handle } = await loadedApp();
    app.actions.showPage("tickets");
    app.actions.pushTicket(3);
    await deleteTicket(handle, 3);
    writeFileSync(app.getState().settingsFile, "{ not json");
    expect(await app.actions.refresh()).toBe(true);
    expect(stack(app)).toEqual(["tickets"]);
    expect(app.getState().noticeKind).toBe("error");
    expect(app.getState().notice).toContain("settings.json");
    expect(app.getState().notice).not.toContain("was deleted");
  });

  test("an error notice already on show gives way to the deleted ticket", async () => {
    const { app, handle } = await loadedApp();
    app.actions.showPage("tickets");
    app.actions.pushTicket(3);
    app.actions.showNotice("an earlier failure", "error");
    await deleteTicket(handle, 3);
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().notice).toBe("ticket 3 was deleted");
    expect(app.getState().noticeKind).toBe("info");
  });

  test("a detail with no ticket id is closed without naming a ticket", async () => {
    const { app } = await loadedApp();
    app.actions.showPage("tickets");
    // @ts-expect-error: a detail is pushed only by pushTicket(), which names its ticket.
    app.actions.pushScreen("ticket");
    app.actions.pushTicket(2);
    expect(await app.actions.refresh()).toBe(true);
    expect(stack(app)).toEqual(["tickets", 2]);
    expect(app.getState().notice).toBeNull();
  });

  test("loading another project closes every detail, with no notice", async () => {
    const { app } = await loadedApp();
    const other = await loadedApp();
    app.actions.showPage("tickets");
    app.actions.pushTicket(1);
    expect(await app.actions.load(other.handle)).toBe(true);
    expect(stack(app)).toEqual(["tickets"]);
    expect(app.getState().notice).toBeNull();
  });
});
