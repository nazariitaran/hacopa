import { afterEach, describe, expect, test } from "bun:test";
import { localDateTime } from "../../../src/core/local-time.ts";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { cellColours, lines, lineWith, rowOf, strayColours } from "../widgets/helpers.tsx";
import { mountTickets, runElsewhere, selectedId, spread, ticketsProject } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const PAGE_DOWN = "\x1b[6~";
const PAGE_UP = "\x1b[5~";

/** `hacopa ticket create` in-process on the same data folder, the description read from stdin. */
async function createWithCli(
  loaded: LoadedApp,
  args: readonly string[],
  description?: string,
): Promise<TicketRecord> {
  const flags = description === undefined ? [] : ["--description", "-"];
  const result = await runCli(
    ["ticket", "create", ...args, ...flags, "--project", loaded.fixture.name, "--json"],
    {
      home: loaded.fixture.env.HACOPA_HOME,
      commands: ALL_COMMANDS,
      ...(description === undefined ? {} : { stdin: description }),
    },
  );
  expect(result.stderr).toBe("");
  return JSON.parse(result.stdout) as TicketRecord;
}

/** `count` numbered lines, `line 001` up. */
function numbered(count: number): string {
  return Array.from({ length: count }, (_, i) => `line ${String(i + 1).padStart(3, "0")}`).join(
    "\n",
  );
}

/** The first description line on show: the number of the topmost `line NNN` in the frame. */
function topLine(frame: string): number {
  const match = frame.match(/line (\d{3})/);
  return match === null ? -1 : Number(match[1]);
}

function topKind(loaded: LoadedApp): string | undefined {
  return loaded.app.getState().screens.at(-1)?.kind;
}

function topTicket(loaded: LoadedApp): number | undefined {
  return loaded.app.getState().screens.at(-1)?.ticketId;
}

/** The app over the Tickets page on the table, with the detail of `id` opened by its keys. */
async function openDetail(loaded: LoadedApp, id: number, height = 30) {
  const mounted = await mountTickets(mount, loaded, { view: "table", height });
  const { app } = loaded;
  await step(mounted.setup, () => app.actions.selectTicket(id));
  const frame = await mounted.enter();
  expect(topTicket(loaded)).toBe(id);
  const pressTab = () => step(mounted.setup, () => mounted.setup.mockInput.pressTab());
  return { ...mounted, frame, pressTab };
}

describe("the fields", () => {
  test("every field of a ticket created through the CLI is in the frame", async () => {
    const loaded = await ticketsProject(spread(1, ["Todo"]));
    const [dependency = -1] = loaded.ids;
    const created = await createWithCli(
      loaded,
      [
        "--title",
        "Fix the login page",
        "--status",
        "In progress",
        "--tag",
        "ui",
        "--tag",
        "Auth",
        "--assignee",
        "ana",
        "--depends-on",
        String(dependency),
      ],
      "The form loses the typed name.\nIt happens on Safari only.",
    );
    expect(await loaded.app.actions.refresh()).toBe(true);
    const { frame, setup } = await openDetail(loaded, created.id);

    expect(frame).toContain(`#${created.id} Fix the login page`);
    expect(lineWith(frame, "Status")).toContain("◐ In progress");
    expect(lineWith(frame, "Tags")).toContain("Auth, ui");
    expect(lineWith(frame, "Assignee")).toContain("ana");
    expect(lineWith(frame, "Created")).toContain(localDateTime(created.created));
    expect(lineWith(frame, "Updated")).toContain(localDateTime(created.updated));
    expect(frame).toContain("The form loses the typed name.");
    expect(frame).toContain("It happens on Safari only.");
    expect(lineWith(frame, `#${dependency} Ticket 1`)).toContain("Todo");

    const theme = loaded.app.getState().theme;
    const spans = setup.captureSpans();
    const statusRow = rowOf(frame, "Status");
    const status = cellColours(spans, statusRow).filter((cell) =>
      "In progress".includes(cell.char),
    );
    expect(status.filter((cell) => cell.char.trim() !== "").map((cell) => cell.fg)).toContain(
      theme.colours.statusStarted,
    );
    expect(strayColours(spans, theme)).toEqual([]);
  });

  test("a ticket with no description, tags, assignee or dependencies says so", async () => {
    const loaded = await ticketsProject(spread(1, ["Todo"]));
    const { frame } = await openDetail(loaded, loaded.ids[0] ?? -1);
    expect(lineWith(frame, "Tags")).toContain("none");
    expect(lineWith(frame, "Assignee")).toContain("none");
    expect(frame).toContain("No description");
    expect(lineWith(frame, "Depends on")).toBeDefined();
    expect(frame).toContain("None");
  });
});

describe("the description", () => {
  test("a description of 200 lines scrolls by key", async () => {
    const loaded = await ticketsProject([{ title: "Long", description: numbered(200) }]);
    const { frame, press, arrow } = await openDetail(loaded, loaded.ids[0] ?? -1);
    expect(topLine(frame)).toBe(1);
    expect(frame).not.toContain("line 200");
    await arrow("down");
    expect(topLine(await arrow("down"))).toBe(3);
    expect(topLine(await arrow("up"))).toBe(2);
    const page = topLine(await press(PAGE_DOWN));
    expect(page).toBeGreaterThan(10);
    expect(topLine(await press(PAGE_UP))).toBe(2);
    const end = await press("END");
    expect(end).toContain("line 200");
    expect(lines(end)[rowOf(end, "line 200") + 1]).toContain("└");
    expect(topLine(await press("HOME"))).toBe(1);
  });

  test("a description of 200 lines scrolls by wheel", async () => {
    const loaded = await ticketsProject([{ title: "Long", description: numbered(200) }]);
    const { frame, setup } = await openDetail(loaded, loaded.ids[0] ?? -1);
    const row = rowOf(frame, "line 001");
    let scrolled = frame;
    for (let i = 0; i < 3; i++) {
      scrolled = await step(setup, () => setup.mockMouse.scroll(10, row, "down"));
    }
    expect(topLine(scrolled)).toBeGreaterThan(1);
    const back = await step(setup, () => setup.mockMouse.scroll(10, row, "up"));
    expect(topLine(back)).toBeLessThan(topLine(scrolled));
  });

  test("a description holding escape sequences draws as plain characters", async () => {
    const description = "\x1b[31mred\x1b[0m and \x1b]52;c;aGk=\x07copied\nnext \x1b[2Jline";
    const loaded = await ticketsProject([{ title: "Escapes", description }]);
    const { frame, setup } = await openDetail(loaded, loaded.ids[0] ?? -1);
    expect(frame).toContain("red and copied");
    expect(frame).toContain("next line");
    expect(frame).not.toContain("[31m");
    expect(frame).not.toContain("52;c");
    expect(frame).not.toContain("\x1b");
    const theme = loaded.app.getState().theme;
    const spans = setup.captureSpans();
    const red = cellColours(spans, rowOf(frame, "red and copied")).filter((cell) =>
      "red".includes(cell.char),
    );
    expect(new Set(red.map((cell) => cell.fg))).toEqual(new Set([theme.colours.text]));
    expect(strayColours(spans, theme)).toEqual([]);
  });

  test("the row keys scroll the description only while it has focus", async () => {
    const loaded = await ticketsProject([
      { title: "First" },
      { title: "Long", description: numbered(200), dependsOn: [1] },
    ]);
    expect(loaded.ids).toEqual([1, 2]);
    const { arrow, pressTab } = await openDetail(loaded, 2);
    expect(topLine(await arrow("down"))).toBe(2);
    await pressTab();
    expect(topLine(await arrow("down"))).toBe(2);
    await pressTab();
    expect(topLine(await arrow("down"))).toBe(3);
  });
});

/** Ticket 3 depends on 1 and 2, each with a long description. */
async function chain(): Promise<LoadedApp> {
  const loaded = await ticketsProject([
    { title: "Base", description: numbered(200) },
    { title: "Other", status: "Done" },
    { title: "Top", description: numbered(200), dependsOn: [1, 2] },
  ]);
  expect(loaded.ids).toEqual([1, 2, 3]);
  return loaded;
}

describe("dependencies", () => {
  test("each dependency shows its id, title and status; enter opens it on top and esc comes back", async () => {
    const loaded = await chain();
    const { frame, pressTab, arrow, enter, pressEscape } = await openDetail(loaded, 3);
    expect(lineWith(frame, "#1 Base")).toContain("○ Todo");
    expect(lineWith(frame, "#2 Other")).toContain("● Done");
    await pressTab();
    await arrow("down");
    const opened = await enter();
    expect(topTicket(loaded)).toBe(2);
    expect(opened).toContain("#2 Other");
    expect(selectedId(loaded.app)).toBe(2);
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual([
      "tickets",
      "ticket",
      "ticket",
    ]);
    const back = await pressEscape();
    expect(topTicket(loaded)).toBe(3);
    expect(back).toContain("#3 Top");
    await pressEscape();
    expect(topKind(loaded)).toBe("tickets");
  });

  test("open a dependency, scroll, esc: the first detail is back at its scroll position", async () => {
    const loaded = await chain();
    const { arrow, press, pressTab, enter, pressEscape } = await openDetail(loaded, 3);
    await press(PAGE_DOWN);
    const scrolled = await arrow("down");
    const at = topLine(scrolled);
    expect(at).toBeGreaterThan(10);
    await pressTab();
    const opened = await enter();
    expect(topTicket(loaded)).toBe(1);
    expect(topLine(opened)).toBe(1);
    await press(PAGE_DOWN);
    expect(topLine(await press(PAGE_DOWN))).toBeGreaterThan(at);
    const back = await pressEscape();
    expect(topTicket(loaded)).toBe(3);
    expect(topLine(back)).toBe(at);
    // The dependency list has focus again, as it had when the dependency opened.
    expect(topLine(await arrow("down"))).toBe(at);
    await pressTab();
    expect(topLine(await arrow("down"))).toBe(at + 1);
  });

  test("a click on a dependency focuses the list, and enter opens the one clicked", async () => {
    const loaded = await chain();
    const { click, enter } = await openDetail(loaded, 3);
    await click("#2 Other");
    await enter();
    expect(topTicket(loaded)).toBe(2);
  });

  test("tab does nothing for a ticket with no dependencies, and enter opens nothing", async () => {
    const loaded = await chain();
    const { pressTab, arrow, enter } = await openDetail(loaded, 1);
    await pressTab();
    expect(topLine(await arrow("down"))).toBe(2);
    await enter();
    expect(topTicket(loaded)).toBe(1);
    expect(loaded.app.getState().screens).toHaveLength(2);
  });
});

describe("after a refresh", () => {
  test("another process deletes the open ticket: the detail closes with a notice", async () => {
    const loaded = await chain();
    const { refresh } = await openDetail(loaded, 3);
    await runElsewhere(loaded, ["ticket", "delete", "3"]);
    const frame = await refresh();
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(lineWith(frame, "ticket 3 was deleted")).toBeDefined();
    expect(frame).not.toContain("Description");
  });

  test("another process changes the open ticket: the detail shows the new values", async () => {
    const loaded = await chain();
    const { refresh } = await openDetail(loaded, 3);
    await runElsewhere(loaded, [
      "ticket",
      "update",
      "3",
      "--title",
      "Renamed",
      "--status",
      "In progress",
      "--assignee",
      "bo",
      "--description",
      "",
    ]);
    const frame = await refresh();
    expect(topTicket(loaded)).toBe(3);
    expect(frame).toContain("#3 Renamed");
    expect(lineWith(frame, "Status")).toContain("◐ In progress");
    expect(lineWith(frame, "Assignee")).toContain("bo");
    expect(frame).toContain("No description");
    const record = loaded.app.getState().project?.tickets.find((ticket) => ticket.id === 3);
    expect(lineWith(frame, "Updated")).toContain(localDateTime(record?.updated ?? ""));
  });

  test("another process deletes a dependency: the detail stays, and the list loses it", async () => {
    const loaded = await chain();
    const { refresh } = await openDetail(loaded, 3);
    await runElsewhere(loaded, ["ticket", "delete", "1"]);
    const frame = await refresh();
    expect(topTicket(loaded)).toBe(3);
    expect(loaded.app.getState().notice).toBeNull();
    expect(frame).not.toContain("#1 Base");
    expect(frame).toContain("#2 Other");
  });

  test("a detail of a dependency closes when the dependency goes; the detail under it stays", async () => {
    const loaded = await chain();
    const { pressTab, enter, refresh, pressEscape } = await openDetail(loaded, 3);
    await pressTab();
    await enter();
    expect(topTicket(loaded)).toBe(1);
    await runElsewhere(loaded, ["ticket", "delete", "1"]);
    const frame = await refresh();
    expect(topTicket(loaded)).toBe(3);
    expect(lineWith(frame, "ticket 1 was deleted")).toBeDefined();
    expect(frame).toContain("#3 Top");
    await pressEscape();
    expect(topKind(loaded)).toBe("tickets");
  });

  test("a detail under another closes when its ticket goes; the one on top stays", async () => {
    const loaded = await chain();
    const { pressTab, enter, refresh, pressEscape } = await openDetail(loaded, 3);
    await pressTab();
    await enter();
    await runElsewhere(loaded, ["ticket", "delete", "3"]);
    const frame = await refresh();
    expect(loaded.app.getState().screens.map((screen) => screen.ticketId)).toEqual([undefined, 1]);
    expect(frame).toContain("#1 Base");
    expect(lineWith(frame, "ticket 3 was deleted")).toBeDefined();
    await pressEscape();
    expect(topKind(loaded)).toBe("tickets");
  });

  test("a dependency the state does not hold shows as unknown, and enter does not open it", async () => {
    const loaded = await chain();
    const { setup, pressTab, arrow, enter } = await openDetail(loaded, 3);
    await runElsewhere(loaded, ["ticket", "create", "--title", "Elsewhere"]);
    await runElsewhere(loaded, ["ticket", "update", "3", "--add-dep", "4"]);
    // A write of the ticket puts the record the service returns into the state, which names 4
    // before a refresh reads ticket 4.
    let updated: TicketRecord | undefined;
    const frame = await step(setup, async () => {
      updated = await loaded.app.actions.updateTicket(3, { assignee: "cy" });
    });
    expect(updated?.dependsOn).toEqual([1, 2, 4]);
    expect(lineWith(frame, "#4")).toContain("#4 unknown ticket");
    await pressTab();
    await arrow("down");
    await arrow("down");
    await enter();
    expect(topTicket(loaded)).toBe(3);
  });
});

describe("commands", () => {
  test("edit, change status and delete say they come later, and leave the detail open", async () => {
    const loaded = await chain();
    const { press, setup } = await openDetail(loaded, 3, 40);
    expect(lineWith(await press("e"), "editing ticket 3 is not available yet")).toBeDefined();
    expect(
      lineWith(await press("s"), "changing the status of ticket 3 is not available yet"),
    ).toBeDefined();
    const deleted = await step(setup, () => setup.mockInput.pressKey("DELETE"));
    expect(lineWith(deleted, "deleting ticket 3 is not available yet")).toBeDefined();
    expect(topTicket(loaded)).toBe(3);
    expect(loaded.app.getState().project?.tickets).toHaveLength(3);
  });

  test("help lists the detail's commands with their keys", async () => {
    const loaded = await chain();
    const { press } = await openDetail(loaded, 3, 60);
    const help = await press("?");
    expect(help).toContain("Ticket");
    for (const title of ["Next part", "Open dependency", "Edit", "Change status", "Delete"]) {
      expect(help).toContain(title);
    }
  });
});
