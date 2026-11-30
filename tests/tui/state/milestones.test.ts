import { afterEach, expect, test } from "bun:test";
import { createMilestone, listMilestones } from "../../../src/service/milestones.ts";
import { openProject } from "../../../src/service/projects.ts";
import { updateTicket } from "../../../src/service/tickets.ts";
import { idArg, runElsewhere, ticketsProject } from "../tickets/helpers.tsx";
import { closeHandles, type LoadedApp } from "./helpers.ts";

afterEach(closeHandles);

/** Each milestone's name with its counts, in order, as the state holds them. */
function counts(loaded: LoadedApp): [string, number, number][] {
  const milestones = loaded.app.getState().project?.milestones ?? [];
  return milestones.map((each) => [each.name, each.tickets, each.complete]);
}

async function project() {
  return ticketsProject(
    [
      { title: "One", status: "To do", milestone: "Alpha" },
      { title: "Two", status: "Done", milestone: "Alpha" },
      { title: "Three", status: "To do" },
      { title: "Four", status: "Backlog", milestone: "Beta" },
    ],
    [],
    ["Alpha", "Beta", "Gamma"],
  );
}

test("the milestones are read with their counts when the project loads", async () => {
  const loaded = await project();
  expect(loaded.app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
  expect(counts(loaded)).toEqual([
    ["Alpha", 2, 1],
    ["Beta", 1, 0],
    ["Gamma", 0, 0],
  ]);
});

test("every ticket write reads the counts again, in the same change as the tickets", async () => {
  const loaded = await project();
  const { app, ids } = loaded;
  const [one = -1, two = -1, three = -1] = ids;
  const changes: [number, number][] = [];
  app.subscribe(() => {
    const state = app.getState().project;
    const gamma = state?.milestones.find((each) => each.name === "Gamma")?.tickets ?? -1;
    const inGamma = state?.tickets.filter((each) => each.milestone === "Gamma").length ?? -1;
    changes.push([gamma, inGamma]);
  });

  const created = await app.actions.saveNewTicket({ title: "Five", milestone: "gamma" });
  expect(created !== undefined && "saved" in created && created.saved.milestone).toBe("Gamma");
  expect(counts(loaded)[2]).toEqual(["Gamma", 1, 0]);

  const held = app.getState().project?.tickets.find((each) => each.id === three);
  const saved = await app.actions.saveTicket(three, { milestone: "Gamma" }, held?.etag ?? "");
  expect(saved !== undefined && "saved" in saved).toBe(true);
  expect(counts(loaded)[2]).toEqual(["Gamma", 2, 0]);

  await app.actions.changeTicketStatus(one, "Done");
  expect(counts(loaded)[0]).toEqual(["Alpha", 2, 2]);

  await app.actions.updateTicket(two, { milestone: null });
  expect(counts(loaded)[0]).toEqual(["Alpha", 1, 1]);

  await app.actions.deleteTicket(one);
  expect(counts(loaded)[0]).toEqual(["Alpha", 0, 0]);

  await app.actions.createTicket({ title: "Six", milestone: "Alpha" });
  expect(counts(loaded)).toEqual([
    ["Alpha", 1, 0],
    ["Beta", 1, 0],
    ["Gamma", 2, 0],
  ]);
  expect(app.getState().project?.milestones).toEqual(await listMilestones(loaded.handle));
  // No change ever showed a count that disagrees with the tickets beside it.
  expect(changes.every(([count, held]) => count === held)).toBe(true);
});

test("a status removal reads the counts again: its tickets move to another category", async () => {
  const loaded = await ticketsProject(
    [{ title: "One", status: "Won't do", milestone: "Alpha" }],
    [{ name: "Won't do", category: "complete" }],
    ["Alpha"],
  );
  expect(counts(loaded)).toEqual([["Alpha", 1, 1]]);
  await loaded.app.actions.removeStatus("Won't do", "To do");
  expect(counts(loaded)).toEqual([["Alpha", 1, 0]]);
});

test("a refresh after another process's writes reads the milestones and their counts again", async () => {
  const loaded = await project();
  const [one = -1, two = -1] = loaded.ids;
  await runElsewhere(loaded, ["ticket", "update", String(one), "--status", "Done"]);
  await runElsewhere(loaded, ["ticket", "delete", String(two)]);
  await runElsewhere(loaded, ["milestone", "create", "Delta"]);
  await runElsewhere(loaded, [
    "milestone",
    "rename",
    await idArg(loaded, "milestone", "Beta"),
    "Bravo",
  ]);
  expect(counts(loaded)[0]).toEqual(["Alpha", 2, 1]);

  expect(await loaded.app.actions.refresh()).toBe(true);
  expect(counts(loaded)).toEqual([
    ["Alpha", 1, 1],
    ["Bravo", 1, 0],
    ["Gamma", 0, 0],
    ["Delta", 0, 0],
  ]);
  const four = loaded.app.getState().project?.tickets.find((each) => each.title === "Four");
  expect(four?.milestone).toBe("Bravo");
});

test("reading a ticket again for the form reads the milestones too", async () => {
  const loaded = await project();
  const [one = -1] = loaded.ids;
  const other = await openProject(
    { id: loaded.fixture.id, name: loaded.fixture.name, folders: [] },
    loaded.fixture.env,
  );
  try {
    await createMilestone(other, "Delta");
    await updateTicket(other, one, { milestone: "Delta" });
  } finally {
    await other.close();
  }
  const fresh = await loaded.app.actions.readTicket(one);
  expect(fresh?.milestone).toBe("Delta");
  expect(counts(loaded).at(-1)).toEqual(["Delta", 1, 0]);
});
