import { afterEach, describe, expect, spyOn, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { HacopaError } from "../../../src/core/errors.ts";
import * as milestoneService from "../../../src/service/milestones.ts";
import {
  deleteMilestone,
  listMilestones,
  updateMilestone,
} from "../../../src/service/milestones.ts";
import { listTickets } from "../../../src/service/tickets.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import {
  cursorRow,
  milestoneTickets,
  refusedMilestoneField,
  typedDate,
} from "../../../src/tui/state/milestones-page.ts";
import { ticketsProject } from "../tickets/helpers.tsx";
import { closeHandles, databaseHash, type LoadedApp, loadedApp, screenKinds } from "./helpers.ts";

afterEach(closeHandles);

describe("cursorRow", () => {
  const rows = [{ id: 4 }, { id: 7 }, { id: 9 }];
  test("is the selected record's row, else the row it was on, else the last", () => {
    expect(cursorRow(rows, 7, 0)).toBe(1);
    expect(cursorRow(rows, 8, 1)).toBe(1);
    expect(cursorRow(rows, null, 0)).toBe(0);
    expect(cursorRow(rows, 8, 5)).toBe(2);
    expect(cursorRow([], null, 0)).toBe(-1);
  });
});

describe("milestoneTickets", () => {
  const ticket = (id: number, milestone: string | null) => ({ id, milestone }) as TicketRecord;
  test("keeps the tickets of the milestone, ignoring case, in the order given", () => {
    const tickets = [ticket(3, "Alpha"), ticket(1, null), ticket(2, "ALPHA"), ticket(5, "Beta")];
    expect(milestoneTickets(tickets, "alpha").map((each) => each.id)).toEqual([3, 2]);
    expect(milestoneTickets(tickets, "Alpha")).toBe(milestoneTickets(tickets, "alpha"));
    expect(milestoneTickets(tickets, "Gamma")).toEqual([]);
  });
});

describe("the form's refusals", () => {
  test("a taken or bad name is the name's, a bad date the date's", () => {
    expect(refusedMilestoneField(new HacopaError("name-taken", "x"))).toBe("name");
    const rule = (name: string) => new HacopaError("validation", "x", { rule: name });
    expect(refusedMilestoneField(rule("milestone-name"))).toBe("name");
    expect(refusedMilestoneField(rule("milestone-date"))).toBe("date");
    expect(refusedMilestoneField(rule("other"))).toBeUndefined();
  });

  test("a blank date is none", () => {
    expect(typedDate("  ")).toBeNull();
    expect(typedDate(" 2026-01-02 ")).toBe("2026-01-02");
  });
});

async function project(): Promise<LoadedApp & { ids: number[] }> {
  return ticketsProject(
    [
      { title: "One", status: "To do", milestone: "Alpha" },
      { title: "Two", status: "Done", milestone: "Alpha" },
      { title: "Three", status: "To do", milestone: "Beta" },
    ],
    [],
    ["Alpha", "Beta", "Gamma"],
  );
}

function databaseOf(loaded: LoadedApp): string {
  return projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
}

describe("the milestone actions", () => {
  test("a move at the end writes nothing", async () => {
    const loaded = await project();
    const gamma = loaded.app.getState().project?.milestones[2]?.id ?? -1;
    const before = databaseHash(databaseOf(loaded));
    expect((await loaded.app.actions.moveMilestoneBy(gamma, 1))?.map((each) => each.name)).toEqual([
      "Alpha",
      "Beta",
      "Gamma",
    ]);
    expect(databaseHash(databaseOf(loaded))).toBe(before);
    expect(loaded.app.getState().milestonesPage).toMatchObject({ selected: gamma, index: 2 });
  });

  test("a delete puts the tickets and the milestones in the state in one change", async () => {
    const loaded = await project();
    const { app } = loaded;
    const alpha = app.getState().project?.milestones[0]?.id ?? -1;
    const seen: [number, number][] = [];
    app.subscribe(() => {
      const project = app.getState().project;
      seen.push([
        project?.milestones.length ?? -1,
        project?.tickets.filter((each) => each.milestone === "Alpha").length ?? -1,
      ]);
    });
    const deletion = await app.actions.deleteMilestone(alpha);
    expect(deletion?.changedTicketIds).toEqual(loaded.ids.slice(0, 2));
    expect(seen).toEqual([[2, 0]]);
    expect(app.getState().project?.tickets).toEqual(await listTickets(loaded.handle));
    expect(app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
  });

  test("a write to a milestone deleted elsewhere reads the milestones and the tickets again", async () => {
    const loaded = await project();
    const { app } = loaded;
    const alpha = app.getState().project?.milestones[0]?.id ?? -1;
    const etag = app.getState().project?.milestones[0]?.etag ?? "";
    await deleteMilestone(loaded.handle, alpha);
    expect(await app.actions.moveMilestoneBy(alpha, 1)).toBeUndefined();
    expect(app.getState().notice).toBe('milestone "Alpha" was deleted');
    expect(app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
    expect(app.getState().project?.tickets).toEqual(await listTickets(loaded.handle));
    expect(await app.actions.editMilestone(alpha, { date: "2026-01-01" }, etag)).toBeUndefined();
    expect(await app.actions.readMilestone(alpha)).toBeUndefined();
    expect(await app.actions.deleteMilestone(alpha)).toBeUndefined();
  });

  test("a form save whose milestone is deleted elsewhere before the read after it shows it gone", async () => {
    const loaded = await project();
    const { app } = loaded;
    const alpha = app.getState().project?.milestones[0];
    const id = alpha?.id ?? -1;
    app.actions.pushMilestone(id);
    const write = milestoneService.updateMilestone;
    const spy = spyOn(milestoneService, "updateMilestone").mockImplementation(
      async (handle, milestone, change, ifEtag) => {
        const written = await write(handle, milestone, change, ifEtag);
        await deleteMilestone(handle, milestone);
        return written;
      },
    );
    try {
      expect(
        await app.actions.editMilestone(id, { date: "2026-01-01" }, alpha?.etag ?? ""),
      ).toBeUndefined();
    } finally {
      spy.mockRestore();
    }
    expect(app.getState().notice).toBe('milestone "Alpha" was deleted');
    expect(app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
    expect(app.getState().project?.tickets).toEqual(await listTickets(loaded.handle));
    expect(screenKinds({ app })).not.toContain("milestone");
  });

  test("a write that finds a milestone renamed elsewhere reads the tickets again", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [alpha = -1, beta = -1] = app.getState().project?.milestones.map((each) => each.id) ?? [];
    await updateMilestone(loaded.handle, alpha, { name: "Renamed" });
    await app.actions.moveMilestoneBy(beta, -1);
    expect(app.getState().project?.milestones.map((each) => each.name)).toEqual([
      "Beta",
      "Renamed",
      "Gamma",
    ]);
    expect(app.getState().project?.tickets).toEqual(await listTickets(loaded.handle));
  });

  test("deleting an empty milestone after a rename elsewhere reads the tickets again", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [, , three = -1] = loaded.ids;
    const [, beta = -1, gamma = -1] =
      app.getState().project?.milestones.map((each) => each.id) ?? [];
    await updateMilestone(loaded.handle, beta, { name: "Second" });
    const deletion = await app.actions.deleteMilestone(gamma);
    expect(deletion?.changedTicketIds).toEqual([]);
    const held = app.getState().project;
    expect(held?.milestones.map((each) => [each.name, each.tickets])).toEqual([
      ["Alpha", 2],
      ["Second", 1],
    ]);
    expect(held?.tickets.find((each) => each.id === three)?.milestone).toBe("Second");
    expect(milestoneTickets(held?.tickets ?? [], "Second").map((each) => each.id)).toEqual([three]);
    expect(held?.tickets).toEqual(await listTickets(loaded.handle));
  });

  test("a ticket write after a rename elsewhere reads the tickets with the milestones", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1, , three = -1] = loaded.ids;
    const beta = app.getState().project?.milestones[1]?.id ?? -1;
    await updateMilestone(loaded.handle, beta, { name: "Second" });
    expect(await app.actions.changeTicketStatus(one, "Done")).toBeDefined();
    const held = app.getState().project;
    expect(held?.milestones.map((each) => each.name)).toEqual(["Alpha", "Second", "Gamma"]);
    expect(held?.tickets.find((each) => each.id === three)?.milestone).toBe("Second");
    expect(held?.tickets).toEqual(await listTickets(loaded.handle));

    await updateMilestone(loaded.handle, beta, { name: "Third" });
    const two = held?.tickets.find((each) => each.id === loaded.ids[1]);
    const saved = await app.actions.saveTicket(two?.id ?? -1, { title: "Two!" }, two?.etag ?? "");
    expect(saved !== undefined && "saved" in saved).toBe(true);
    expect(app.getState().project?.tickets.find((each) => each.id === three)?.milestone).toBe(
      "Third",
    );
  });

  test("a ticket write with no milestone changed elsewhere does not read the tickets again", async () => {
    const loaded = await project();
    const { app } = loaded;
    const [one = -1, two = -1] = loaded.ids;
    const before = app.getState().project?.tickets.find((each) => each.id === two);
    await app.actions.changeTicketStatus(one, "Done");
    // The record the state held for an untouched ticket is the same object.
    expect(app.getState().project?.tickets.find((each) => each.id === two)).toBe(before);
  });

  test("an edit writes the name and the date in one write against the etag", async () => {
    const loaded = await project();
    const { app } = loaded;
    const alpha = app.getState().project?.milestones[0];
    const spy = spyOn(milestoneService, "updateMilestone");
    try {
      const result = await app.actions.editMilestone(
        alpha?.id ?? -1,
        { name: "Launch", date: "2027-01-01" },
        alpha?.etag ?? "",
      );
      expect(result !== undefined && "saved" in result && result.saved).toMatchObject({
        name: "Launch",
        date: "2027-01-01",
      });
      expect(spy.mock.calls.map((call) => call.slice(1))).toEqual([
        [alpha?.id, { name: "Launch", date: "2027-01-01" }, alpha?.etag],
      ]);
    } finally {
      spy.mockRestore();
    }
    expect(app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
    expect(app.getState().project?.tickets).toEqual(await listTickets(loaded.handle));
  });

  test("a stale etag comes back as a conflict for the form, and the milestone is read afresh", async () => {
    const loaded = await project();
    const { app } = loaded;
    const alpha = app.getState().project?.milestones[0];
    const id = alpha?.id ?? -1;
    await updateMilestone(loaded.handle, id, { name: "Renamed" });
    const before = databaseHash(databaseOf(loaded));
    const result = await app.actions.editMilestone(id, { date: null }, alpha?.etag ?? "");
    expect(result !== undefined && "refused" in result && result.refused.code).toBe("conflict");
    expect(app.getState().notice).toBeNull();
    expect(loaded.logText()).toContain('"code":"conflict"');
    expect(databaseHash(databaseOf(loaded))).toBe(before);
    const fresh = await app.actions.readMilestone(id);
    expect(fresh).toMatchObject({ id, name: "Renamed", date: null });
    expect(fresh?.etag).not.toBe(alpha?.etag);
    expect(app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
    expect(app.getState().project?.tickets).toEqual(await listTickets(loaded.handle));
  });

  test("a refusal comes back for the form, and logs its code but no name", async () => {
    const loaded = await project();
    const result = await loaded.app.actions.createMilestone("alpha", null);
    expect(result !== undefined && "refused" in result && result.refused.code).toBe("name-taken");
    expect(loaded.app.getState().notice).toBeNull();
    expect(loaded.logText()).toContain('"code":"name-taken"');
    expect(loaded.logText().toLowerCase()).not.toContain("alpha");
  });

  test("another project starts the selections and the filter afresh, and a refresh keeps them", async () => {
    const { app } = await loadedApp();
    app.actions.queryMilestones("beta");
    app.actions.selectMilestone(7, 3);
    app.actions.selectMilestoneTicket(9, 2);
    await app.actions.refresh();
    expect(app.getState().milestonesPage).toEqual({
      query: "beta",
      selected: 7,
      index: 3,
      ticket: 9,
      ticketIndex: 2,
    });
    const other = await loadedApp();
    expect(await app.actions.load(other.handle)).toBe(true);
    expect(app.getState().milestonesPage).toEqual({
      query: "",
      selected: null,
      index: 0,
      ticket: null,
      ticketIndex: 0,
    });
  });
});
