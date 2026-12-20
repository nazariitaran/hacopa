import { afterEach, describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { act } from "react";
import type { StatusRecord } from "../../../src/core/entities/status.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import { ICONS } from "../../../src/core/icons.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { CURSOR, unmark, until as waitUntil } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, databaseHash, type LoadedApp, loadedApp } from "../state/helpers.ts";
import { focusConfirm, focusedButton, lines, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const { check } = ICONS.unicode;

/** The settings over the Tickets page, focus on the status list of the Statuses section. */
async function openStatuses(loaded: LoadedApp, size = { width: 100, height: 50 }) {
  const { app } = loaded;
  const clock = new ManualClock();
  app.actions.showPage("tickets");
  const harness = await mountApp(mount, {
    app,
    followLook: true,
    renderer: { clock, ...size },
  });
  const { setup } = harness;
  const press = (key: Parameters<typeof setup.mockInput.pressKey>[0], shift = false) =>
    step(setup, () => setup.mockInput.pressKey(key, { shift }));
  const arrow = (direction: "up" | "down", shift = false) =>
    step(setup, () => setup.mockInput.pressArrow(direction, { shift }));
  const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
  const enter = () => step(setup, () => setup.mockInput.pressEnter());
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  /** Draws frames until the check holds: a write runs after the key that asks for it. */
  const until = (check: () => boolean) => waitUntil(setup, check);
  const screens = () => app.getState().screens.map((screen) => screen.kind);
  await press(",");
  await step(setup, () => setup.mockInput.pressArrow("down"));
  const frame = await step(setup, () => setup.mockInput.pressArrow("right"));
  return { ...harness, frame, press, arrow, tab, enter, type, pressEscape, until, screens };
}

type Statuses = Awaited<ReturnType<typeof openStatuses>>;

function home(loaded: LoadedApp): string {
  return loaded.fixture.env.HACOPA_HOME;
}

async function cli(loaded: LoadedApp, args: readonly string[]): Promise<unknown> {
  const result = await runCli([...args, "--project", "demo", "--json"], {
    home: home(loaded),
    commands: ALL_COMMANDS,
  });
  expect(result.stderr).toBe("");
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout);
}

/** `hacopa status list --json` agrees with the statuses the screen holds. */
async function expectCliAgrees(loaded: LoadedApp): Promise<StatusRecord[]> {
  const listed = (await cli(loaded, ["status", "list"])) as StatusRecord[];
  expect(listed).toEqual([...(loaded.app.getState().project?.statuses ?? [])]);
  return listed;
}

function namesOf(statuses: readonly StatusRecord[]): string[] {
  return statuses.map((status) => status.name);
}

function statusNames(loaded: LoadedApp): string[] {
  return namesOf(loaded.app.getState().project?.statuses ?? []);
}

/** A project with no fixture tickets and three in In progress. */
async function withThreeInProgress(): Promise<{ loaded: LoadedApp; ids: number[] }> {
  const ids: number[] = [];
  const loaded = await loadedApp(0, async (handle) => {
    for (const title of ["one", "two", "three"]) {
      ids.push((await createTicket(handle, { title, status: "In progress" })).id);
    }
  });
  return { loaded, ids };
}

/** Moves the list's cursor to the status. */
async function cursorTo(statuses: Statuses, loaded: LoadedApp, name: string) {
  await statuses.press("HOME");
  const at = statusNames(loaded).indexOf(name);
  let frame = statuses.setup.captureCharFrame();
  for (let step = 0; step < at; step++) frame = await statuses.arrow("down");
  return frame;
}

/** The row of the status list that names the status, after the cursor gutter, its mark left out. */
function statusRow(frame: string, name: string): string {
  return (
    lines(frame)
      .map(unmark)
      .find((line) => new RegExp(`│ +${name} `).test(line)) ?? ""
  );
}

/** The line of the status list's cursor: right of the sidebar, which has a cursor of its own. */
function listCursor(frame: string): string | undefined {
  return lines(frame).find((line) => line.slice(line.indexOf("│") + 1).includes(CURSOR));
}

/** The option under an open select's cursor, in the dialog whose title is on row `from`. */
function optionUnderCursor(frame: string, from: number): string | undefined {
  for (const line of lines(frame).slice(from)) {
    if (line.includes(CURSOR)) return line.slice(line.indexOf(CURSOR) + 1).match(/\S+/)?.[0];
  }
  return undefined;
}

describe("the list", () => {
  test("shows each status in order with its category, the starting one marked", async () => {
    const loaded = await loadedApp();
    const { frame } = await openStatuses(loaded, { width: 110, height: 50 });
    expect(frame).toContain("New tickets start in this status");
    const order = ["Backlog", "To do", "In progress", "Done"].map((name) =>
      lines(frame).map(unmark).indexOf(statusRow(frame, name)),
    );
    expect(order.every((row, index) => index === 0 || row === (order[index - 1] ?? 0) + 1)).toBe(
      true,
    );
    expect(statusRow(frame, "Backlog")).toContain(`${ICONS.unicode.statusBacklog} backlog`);
    expect(statusRow(frame, "In progress")).toContain(`${ICONS.unicode.statusStarted} started`);
    expect(statusRow(frame, "To do")).toContain(check);
    expect(statusRow(frame, "Done")).not.toContain(check);
  });

  test("each status shows how many tickets it holds", async () => {
    const { loaded } = await withThreeInProgress();
    const { frame } = await openStatuses(loaded);
    expect(statusRow(frame, "In progress")).toMatch(/started\s+3\b/);
    expect(statusRow(frame, "Done")).toMatch(/complete\s+0\b/);
  });

  test("the footer shows every key at 80 columns", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded, { width: 80, height: 30 });
    const footer = footerOf(statuses.frame);
    for (const hint of ["↑↓ Move", "a Add", "s Start", "r Rename", "⇧↑↓ Reorder", "del Remove"]) {
      expect(footer).toContain(hint);
    }
  });

  test("tab walks from the list to the sidebar and back", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    const active = () =>
      statuses.keymap
        .getCommandEntries({ visibility: "active" })
        .map((entry) => entry.command.name);
    expect(active()).toContain("statuses.add");
    await statuses.tab();
    expect(active()).not.toContain("statuses.add");
    await statuses.tab(true);
    expect(active()).toContain("statuses.add");
  });
});

describe("each action, and `hacopa status list` agrees", () => {
  test("add", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    let frame = await statuses.press("a");
    expect(frame).toContain("Add a status");
    await statuses.type("Review");
    await statuses.tab();
    await statuses.enter();
    await statuses.arrow("down");
    await statuses.enter();
    await statuses.tab();
    expect(focusedButton(statuses.setup)).toBe("[ Add ]");
    await statuses.enter();
    frame = await statuses.until(() => statusNames(loaded).includes("Review"));
    expect(statuses.screens()).toEqual(["tickets", "settings"]);
    expect(loaded.app.getState().project?.statuses.at(-1)).toMatchObject({
      name: "Review",
      category: "started",
    });
    expect(listCursor(frame)).toMatch(/ Review /);
    await expectCliAgrees(loaded);
  });

  test("rename", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "To do");
    const frame = await statuses.press("r");
    expect(frame).toContain("Rename To do");
    for (let typed = 0; typed < 5; typed++) await statuses.press("BACKSPACE");
    await statuses.type("Ready");
    await statuses.enter();
    await statuses.until(() => statusNames(loaded).includes("Ready"));
    expect(statuses.screens()).toEqual(["tickets", "settings"]);
    const listed = await expectCliAgrees(loaded);
    expect(namesOf(listed)).toEqual(["Backlog", "Ready", "In progress", "Done"]);
    const tickets = (await cli(loaded, ["ticket", "list"])) as TicketRecord[];
    expect(loaded.app.getState().project?.tickets).toEqual(tickets);
    expect(tickets.some((ticket) => ticket.status === "Ready")).toBe(true);
  });

  test("move down and up", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "In progress");
    await statuses.arrow("down", true);
    await statuses.until(() => statusNames(loaded)[3] === "In progress");
    let listed = await expectCliAgrees(loaded);
    expect(namesOf(listed)).toEqual(["Backlog", "To do", "Done", "In progress"]);

    // The cursor stays on the status it moved.
    await statuses.arrow("up", true);
    await statuses.arrow("up", true);
    await statuses.until(() => statusNames(loaded)[1] === "In progress");
    listed = await expectCliAgrees(loaded);
    expect(namesOf(listed)).toEqual(["Backlog", "In progress", "To do", "Done"]);
  });

  test("two moves sent before the first is written each move the status one place", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "Done");
    await step(statuses.setup, () => {
      statuses.setup.mockInput.pressArrow("up", { shift: true });
      statuses.setup.mockInput.pressArrow("up", { shift: true });
    });
    await statuses.until(() => statusNames(loaded)[1] === "Done");
    const listed = await expectCliAgrees(loaded);
    expect(namesOf(listed)).toEqual(["Backlog", "Done", "To do", "In progress"]);
  });

  test("after a refresh drops the status under the cursor, a command acts on the row now in its place", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "In progress");
    await cli(loaded, ["status", "remove", "In progress"]);
    await act(() => loaded.app.actions.refresh());
    const frame = await step(statuses.setup);
    expect(listCursor(frame)).toMatch(/ Done /);

    await statuses.press("s");
    await statuses.until(
      () => loaded.app.getState().project?.statuses.find((s) => s.isStarting)?.name === "Done",
    );
    const listed = await expectCliAgrees(loaded);
    expect(listed.find((status) => status.isStarting)?.name).toBe("Done");
  });

  test("move up on the first status does nothing", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const before = databaseHash(database);
    await statuses.arrow("up", true);
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
    expect(statusNames(loaded)[0]).toBe("Backlog");
  });

  test("set as the starting status", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "In progress");
    await statuses.press("s");
    const frame = await statuses.until(
      () =>
        loaded.app.getState().project?.statuses.find((s) => s.isStarting)?.name === "In progress",
    );
    expect(statusRow(frame, "In progress")).toContain(check);
    expect(statusRow(frame, "To do")).not.toContain(check);
    const listed = await expectCliAgrees(loaded);
    expect(listed.find((status) => status.isStarting)?.name).toBe("In progress");
  });

  test("remove a status no ticket is in, after a confirm", async () => {
    const loaded = await loadedApp(0);
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "Done");
    const frame = await statuses.press("DELETE");
    expect(frame).toContain("No ticket is in it.");
    expect(await focusConfirm(statuses.setup)).toBe("[ Remove ]");
    await statuses.enter();
    await statuses.until(() => !statusNames(loaded).includes("Done"));
    expect(loaded.app.getState().notice).toBe("Done removed");
    const listed = await expectCliAgrees(loaded);
    expect(namesOf(listed)).toEqual(["Backlog", "To do", "In progress"]);
  });

  test("cancelling the confirm for a status no ticket is in leaves the database file unchanged", async () => {
    const loaded = await loadedApp(0);
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "Done");
    const before = databaseHash(database);
    await statuses.press("DELETE");
    expect(statuses.screens()).toEqual(["tickets", "settings", "dialog"]);
    await statuses.pressEscape();
    expect(statuses.screens()).toEqual(["tickets", "settings"]);
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
    expect(statusNames(loaded)).toContain("Done");
  });

  test("the add dialog's category offers the three categories a new status can have", async () => {
    const loaded = await loadedApp();
    const statuses = await openStatuses(loaded);
    let frame = await statuses.press("a");
    const title = rowOf(frame, "Add a status");
    await statuses.tab();
    await statuses.enter();
    frame = await statuses.press("HOME");
    const offered: string[] = [];
    for (let option = optionUnderCursor(frame, title); option !== undefined; ) {
      if (offered.at(-1) === option) break;
      offered.push(option);
      frame = await statuses.arrow("down");
      option = optionUnderCursor(frame, title);
    }
    expect(offered).toEqual(["unstarted", "started", "complete"]);
  });
});

describe("removing a status that tickets are in", () => {
  test("the dialog opens on Backlog; confirming moves the tickets there and says how many", async () => {
    const { loaded, ids } = await withThreeInProgress();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "In progress");
    const frame = await statuses.press("DELETE");
    expect(frame).toContain("Remove In progress");
    expect(frame).toContain("3 tickets in In progress will move to:");
    expect(optionUnderCursor(frame, rowOf(frame, "Remove In progress"))).toBe("Backlog");
    await statuses.enter();
    await statuses.until(() => !statusNames(loaded).includes("In progress"));

    expect(loaded.app.getState().notice).toBe("In progress removed; 3 tickets moved to Backlog");
    const inBacklog = (await cli(loaded, [
      "ticket",
      "list",
      "--status",
      "Backlog",
    ])) as TicketRecord[];
    expect(inBacklog.map((ticket) => ticket.id).sort()).toEqual([...ids].sort());
    expect(loaded.app.getState().project?.tickets).toEqual(inBacklog);
    await expectCliAgrees(loaded);
  });

  test("another status chosen in the dialog gets the tickets", async () => {
    const { loaded, ids } = await withThreeInProgress();
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "In progress");
    await statuses.press("DELETE");
    // The options are the other statuses: Backlog, To do, Done.
    await statuses.arrow("down");
    await statuses.arrow("down");
    await statuses.enter();
    await statuses.until(() => !statusNames(loaded).includes("In progress"));

    expect(loaded.app.getState().notice).toBe("In progress removed; 3 tickets moved to Done");
    const inDone = (await cli(loaded, ["ticket", "list", "--status", "Done"])) as TicketRecord[];
    expect(inDone.map((ticket) => ticket.id).sort()).toEqual([...ids].sort());
    const inBacklog = (await cli(loaded, ["ticket", "list", "--status", "Backlog"])) as unknown[];
    expect(inBacklog).toEqual([]);
    await expectCliAgrees(loaded);
  });

  test("Backlog is under the cursor though it is not the first status", async () => {
    const { loaded, ids } = await withThreeInProgress();
    const statuses = await openStatuses(loaded);
    await statuses.arrow("down", true);
    await statuses.until(() => statusNames(loaded)[1] === "Backlog");
    await cursorTo(statuses, loaded, "In progress");
    const frame = await statuses.press("DELETE");
    const title = rowOf(frame, "Remove In progress");
    expect(optionUnderCursor(frame, title)).toBe("Backlog");
    await statuses.enter();
    await statuses.until(() => !statusNames(loaded).includes("In progress"));
    expect(loaded.app.getState().notice).toBe("In progress removed; 3 tickets moved to Backlog");
    const inBacklog = (await cli(loaded, [
      "ticket",
      "list",
      "--status",
      "Backlog",
    ])) as TicketRecord[];
    expect(inBacklog.map((ticket) => ticket.id).sort()).toEqual([...ids].sort());
  });

  test("cancel in the dialog leaves the database file unchanged", async () => {
    const { loaded } = await withThreeInProgress();
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "In progress");
    const before = databaseHash(database);
    await statuses.press("DELETE");
    expect(statuses.screens()).toEqual(["tickets", "settings", "dialog"]);
    await statuses.pressEscape();
    expect(statuses.screens()).toEqual(["tickets", "settings"]);
    // Any write would have been queued before this read.
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
    expect(statusNames(loaded)).toContain("In progress");
    expect(loaded.app.getState().notice).toBeNull();
  });
});

describe("refusals", () => {
  test("a taken name shows the message under the field, keeps the dialog open and writes nothing", async () => {
    const loaded = await loadedApp();
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const statuses = await openStatuses(loaded);
    await cursorTo(statuses, loaded, "To do");
    const before = databaseHash(database);
    await statuses.press("r");
    for (let typed = 0; typed < 5; typed++) await statuses.press("BACKSPACE");
    await statuses.type("done");
    await statuses.enter();
    const message = 'a status is already named "Done"';
    const frame = await statuses.until(() => statuses.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "Rename To do") + 3);
    expect(statuses.screens()).toEqual(["tickets", "settings", "dialog"]);
    expect(loaded.app.getState().notice).toBeNull();
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
    await expectCliAgrees(loaded);
  });

  test("adding a taken name is refused the same way", async () => {
    const loaded = await loadedApp();
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const statuses = await openStatuses(loaded);
    const before = databaseHash(database);
    await statuses.press("a");
    await statuses.type("to do");
    await statuses.enter();
    await statuses.until(() =>
      statuses.setup.captureCharFrame().includes('a status is already named "To do"'),
    );
    expect(statuses.screens()).toEqual(["tickets", "settings", "dialog"]);
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
  });

  test("Backlog offers no rename and no remove", async () => {
    const loaded = await loadedApp();
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const statuses = await openStatuses(loaded);
    const before = databaseHash(database);
    await cursorTo(statuses, loaded, "Backlog");
    await statuses.press("r");
    await statuses.press("DELETE");
    await statuses.press("BACKSPACE");
    expect(statuses.screens()).toEqual(["tickets", "settings"]);
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
  });

  test("removing the starting status shows why it cannot, with no dialog", async () => {
    const loaded = await loadedApp();
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const statuses = await openStatuses(loaded);
    const before = databaseHash(database);
    await cursorTo(statuses, loaded, "To do");
    await statuses.press("DELETE");
    expect(statuses.screens()).toEqual(["tickets", "settings"]);
    expect(loaded.app.getState().notice).toBe(
      "To do is the status new tickets start in; set another one before removing it",
    );
    expect(loaded.app.getState().noticeKind).toBe("error");
    await act(() => loaded.app.actions.refresh());
    expect(databaseHash(database)).toBe(before);
  });
});
