import { afterEach, describe, expect, test } from "bun:test";
import { localDateTime } from "../../../src/core/local-time.ts";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import { addTicketComment } from "../../../src/service/comments.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { footerOf } from "../commands/harness.tsx";
import { createDocs, type DocsSpec, pageNamed } from "../docs/helpers.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import {
  closeHandles,
  databaseHash,
  type LoadedApp,
  loadedApp,
  topKind,
} from "../state/helpers.ts";
import {
  cellColours,
  columnOf,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";
import {
  markedRowOf,
  mountTickets,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
  until,
} from "./helpers.tsx";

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

/** A list of `count` numbered items, `line 001` up, one row each. */
function numbered(count: number): string {
  return Array.from({ length: count }, (_, i) => `- line ${String(i + 1).padStart(3, "0")}`).join(
    "\n",
  );
}

/** The first description line on show: the number of the topmost `line NNN` in the frame. */
function topLine(frame: string): number {
  const match = frame.match(/line (\d{3})/);
  return match === null ? -1 : Number(match[1]);
}

function topTicket(loaded: LoadedApp): number | undefined {
  return loaded.app.getState().screens.at(-1)?.ticketId;
}

/**
 * The app over the Tickets page on the table, with the detail of `id` opened by its keys. At the
 * default width the properties stand beside the description; below 100 columns, above it.
 */
async function openDetail(loaded: LoadedApp, id: number, height = 30, width = 100) {
  const mounted = await mountTickets(mount, loaded, { view: "table", height, width });
  const { app } = loaded;
  await step(mounted.setup, () => app.actions.selectTicket(id));
  const frame = await mounted.enter();
  expect(topTicket(loaded)).toBe(id);
  const pressTab = () => step(mounted.setup, () => mounted.setup.mockInput.pressTab());
  return { ...mounted, frame, pressTab };
}

describe("the fields", () => {
  test("every field of a ticket created through the CLI is in the frame", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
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
    const { frame, setup } = await openDetail(loaded, created.id, 30, 120);

    expect(frame).toContain(`#${created.id} Fix the login page`);
    expect(lineWith(frame, "Status")).toContain("◐ In progress");
    expect(lineWith(frame, "Tags")).toContain("Auth, ui");
    expect(lineWith(frame, "Assignee")).toContain("@ana");
    expect(lineWith(frame, "Created")).toContain(localDateTime(created.created));
    expect(lineWith(frame, "Updated")).toContain(localDateTime(created.updated));
    expect(frame).toContain("The form loses the typed name.");
    expect(frame).toContain("It happens on Safari only.");
    expect(lineWith(frame, `#${dependency} Ticket 1`)).toContain(`○ #${dependency}`);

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

  test("a ticket with nothing but a title leaves the empty properties and sections out", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    for (const width of [100, 80]) {
      const { frame } = await openDetail(loaded, loaded.ids[0] ?? -1, 30, width);
      expect(frame).toContain("No description");
      for (const absent of ["Tags", "Assignee", "Milestone ", "Depends on", "Blocks", "Comments"]) {
        expect(frame).not.toContain(absent);
      }
    }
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
    // The last line stands at the foot of the page, above the notice line and the footer.
    expect(rowOf(end, "line 200")).toBe(lines(end).length - 4);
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
    const red = cellColours(spans, rowOf(frame, "red and copied"))
      .slice(0, "  red and copied".length)
      .filter((cell) => "red".includes(cell.char));
    expect(new Set(red.map((cell) => cell.fg))).toEqual(new Set([theme.colours.text]));
    expect(strayColours(spans, theme)).toEqual([]);
  });

  test("a mermaid fence draws its diagram; space on its caption shows the source, and enter opens nothing", async () => {
    const description = "The flow.\n\n```mermaid\nflowchart TD\n  a[Alpha] --> b[Beta]\n```";
    const loaded = await ticketsProject([{ title: "Diagram", description }]);
    const { frame, setup, press, enter, pressTab } = await openDetail(loaded, 1);
    expect(lineWith(frame, "│ Alpha │")).not.toContain("a[Alpha]");
    lineWith(frame, "Flowchart");

    const focused = await pressTab();
    expect(footerOf(focused)).toContain("space Toggle");
    expect(footerOf(focused)).not.toContain("enter");
    expect(await press(" ")).toContain("a[Alpha] --> b[Beta]");
    expect(await enter()).toContain("a[Alpha] --> b[Beta]");
    expect(topTicket(loaded)).toBe(1);
    expect(await press(" ")).toContain("│ Alpha │");
    expect(strayColours(setup.captureSpans(), loaded.app.getState().theme)).toEqual([]);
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
  test("hopping between a ticket and its dependency keeps one resize listener however deep the stack", async () => {
    const loaded = await chain();
    const { setup, pressTab, enter } = await openDetail(loaded, 3);
    for (let hop = 0; hop < 6; hop++) {
      await pressTab();
      await enter();
      expect(topTicket(loaded)).toBe(1);
      await pressTab();
      await enter();
      expect(topTicket(loaded)).toBe(3);
    }
    expect(loaded.app.getState().screens.length).toBeGreaterThan(12);
    expect(setup.renderer.listenerCount("resize")).toBeLessThanOrEqual(2);
  });

  test("each dependency shows its id, title and status; enter opens it on top and esc comes back", async () => {
    const loaded = await chain();
    const { frame, pressTab, arrow, enter, pressEscape } = await openDetail(loaded, 3);
    expect(lineWith(frame, "#1 Base")).toContain("○ #1 Base");
    expect(lineWith(frame, "#2 Other")).toContain("● #2 Other");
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
    expect(at).toBeGreaterThan(9);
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

  test("tab does nothing for a ticket with no dependencies and nothing blocked, and enter opens nothing", async () => {
    const loaded = await ticketsProject([{ title: "Solo", description: numbered(200) }]);
    const { pressTab, arrow, enter } = await openDetail(loaded, 1);
    await pressTab();
    expect(topLine(await arrow("down"))).toBe(2);
    await enter();
    expect(topTicket(loaded)).toBe(1);
    expect(loaded.app.getState().screens).toHaveLength(2);
  });

  test("Blocks lists tickets that depend on this ticket, tab focuses it, and enter opens the blocked ticket", async () => {
    const loaded = await chain();
    const { frame, pressTab, enter, pressEscape } = await openDetail(loaded, 1);
    lineWith(frame, "Blocks");
    expect(lineWith(frame, "#3 Top")).toContain("○ #3 Top");
    await pressTab();
    const opened = await enter();
    expect(topTicket(loaded)).toBe(3);
    expect(opened).toContain("#3 Top");
    await pressEscape();
    expect(topTicket(loaded)).toBe(1);
  });

  test("beside the properties the sections have a rule for a heading and no border", async () => {
    const loaded = await chain();
    const { frame } = await openDetail(loaded, 3);
    expect(lineWith(frame, "Description")).toMatch(/^ Description [─━]+ │ Status/);
    expect(lineWith(frame, "Depends on")).toContain("│ Depends on 2");
    expect(frame).not.toContain("┌");
  });

  test("on a narrow screen the properties are one line, the links chips of ids, the description boxed", async () => {
    const loaded = await chain();
    const { frame, pressTab, arrow, enter } = await openDetail(loaded, 3, 24, 80);
    expect(lineWith(frame, "○ To do")).toContain("blocked by #1");
    expect(lineWith(frame, "Depends on")).toContain("○ #1  ● #2");
    expect(lineWith(frame, "Description")).toContain("┌─Description");
    expect(frame).not.toContain("#1 Base");
    expect(footerOf(frame)).toContain("tab Next");

    // The title shows once the chip has the cursor.
    expect(await pressTab()).toContain("#1 Base (To do)");
    expect(await arrow("right")).toContain("#2 Other (Done)");
    expect(await arrow("left")).toContain("#1 Base (To do)");
    await arrow("right");
    await enter();
    expect(topTicket(loaded)).toBe(2);
  });

  test("a narrow screen shows two rows of chips, and more as the cursor reaches them", async () => {
    const many = Array.from({ length: 30 }, (_, i) => i + 1);
    const loaded = await ticketsProject([
      ...spread(30, ["To do"]),
      { title: "Many", dependsOn: many },
    ]);
    const { frame, pressTab, press } = await openDetail(loaded, 31, 24, 80);
    const rows = lines(frame);
    const first = rows.findIndex((line) => line.includes("Depends on"));
    expect(rows[first]).toMatch(/Depends on +○ #1 .*○ #10$/);
    expect(rows[first + 1]).toMatch(/^ \+11 +○ #11 .*○ #19$/);
    expect(frame).not.toContain("#20");
    await pressTab();
    const end = await press("END");
    expect(end).toContain("#30 Ticket 30 (To do)");
    expect(end).not.toContain("#1 ○");
  });

  test("a resize across 100 columns keeps the description's scroll", async () => {
    const loaded = await chain();
    const { setup, press } = await openDetail(loaded, 3);
    const at = topLine(await press(PAGE_DOWN));
    expect(at).toBeGreaterThan(1);
    const narrow = await step(setup, () => setup.resize(80, 30));
    expect(narrow).toContain("┌─Description");
    expect(topLine(narrow)).toBe(at);
    const wide = await step(setup, () => setup.resize(120, 30));
    expect(topLine(wide)).toBe(at);
  });
});

describe("after a refresh", () => {
  test("another process deletes the open ticket: the detail closes with a notice", async () => {
    const loaded = await chain();
    const { refresh } = await openDetail(loaded, 3);
    await runElsewhere(loaded, ["ticket", "delete", "3"]);
    const frame = await refresh();
    expect(loaded.app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    lineWith(frame, "#3 was deleted");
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
    lineWith(frame, "#1 was deleted");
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
    lineWith(frame, "#3 was deleted");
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
  test("delete and backspace, which the delete key of a Mac keyboard sends, ask to delete the ticket", async () => {
    const loaded = await chain();
    const { press, pressEscape } = await openDetail(loaded, 3, 40);
    for (const key of ["DELETE", "BACKSPACE"] as const) {
      expect(await press(key)).toContain("Delete #3 ");
      expect(topKind(loaded)).toBe("dialog");
      await pressEscape();
      expect(topTicket(loaded)).toBe(3);
    }
  });

  test("help lists the detail's commands that can act now, each with its keys", async () => {
    const loaded = await chain();
    const { press, pressTab, pressEscape } = await openDetail(loaded, 3, 60);
    let help = await press("?");
    // The focused description's row keys come first, under their own heading.
    expect(markedRowOf(help, "Rows")).toBeGreaterThan(0);
    expect(markedRowOf(help, "Rows")).toBeLessThan(rowOf(help, "  Ticket  "));
    expect(lineWith(help, "pgdn")).toContain("Page down");
    expect(help).toContain("Ticket");
    for (const title of ["Next part", "Edit", "Change status"]) expect(help).toContain(title);
    expect(lineWith(help, "Delete")).toContain("del, ⌫");
    // The description has focus, so there is no dependency to open.
    expect(help).not.toContain("Open dependency");
    await pressEscape();
    await pressTab();
    help = await press("?");
    expect(help).toContain("Open dependency");
    expect(markedRowOf(help, "Rows")).toBeGreaterThan(0);
    expect(markedRowOf(help, "Rows")).toBeLessThan(rowOf(help, "Open dependency"));
  });

  test("with no dependencies or blocked tickets, help leaves out the next part and opening a dependency", async () => {
    const loaded = await ticketsProject([{ title: "Solo", description: "Body" }]);
    const { press } = await openDetail(loaded, 1, 60);
    const help = await press("?");
    expect(help).toContain("Change status");
    expect(help).not.toContain("Next part");
    expect(help).not.toContain("Open dependency");
  });

  test("with the cursor on a dependency the state does not hold, help leaves out opening it", async () => {
    const loaded = await ticketsProject([{ title: "Base" }, { title: "Top", dependsOn: [1] }]);
    const { setup, pressTab, press } = await openDetail(loaded, 2, 60);
    await runElsewhere(loaded, ["ticket", "create", "--title", "Elsewhere"]);
    await runElsewhere(loaded, ["ticket", "update", "2", "--depends-on", "3"]);
    await step(setup, async () => {
      await loaded.app.actions.updateTicket(2, { assignee: "cy" });
    });
    await pressTab();
    const help = await press("?");
    expect(help).toContain("Next part");
    expect(help).not.toContain("Open dependency");
  });
});

describe("the description as markdown", () => {
  /** Ticket 1 `Fix the login`, ticket 2 `Spec` with the description given, and the pages given. */
  async function described(description: string, pages: DocsSpec["pages"] = []) {
    const loaded = await loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Fix the login" });
      await createTicket(handle, { title: "Spec", description });
      await createDocs(handle, { pages });
    });
    return loaded;
  }

  /** The colours of the first cell of `text` on the first line that holds it. */
  function cellOf(setup: Mounted, text: string) {
    const frame = setup.captureCharFrame();
    const row = rowOf(frame, text);
    return cellColours(setup.captureSpans(), row)[columnOf(lines(frame)[row] ?? "", text)];
  }

  /** The frame's rows from the one holding `first` to the one holding `last`. */
  function rowsBetween(frame: string, first: string, last: string): string[] {
    return lines(frame).slice(rowOf(frame, first), rowOf(frame, last) + 1);
  }

  const MARKDOWN = [
    "# Plan",
    "",
    "- one",
    "- two",
    "",
    "```ts",
    "const a = 1;",
    "```",
    "",
    "See [[setup]] and [[#1]].",
  ].join("\n");

  test("a heading, a list, a code block, a page link and a ticket link draw as a page does, and both links open", async () => {
    const loaded = await described(MARKDOWN, [
      { name: "Setup", body: "Setup steps" },
      { name: "Same", body: MARKDOWN },
    ]);
    const { app } = loaded;
    const { frame, setup, pressTab, enter, pressEscape } = await openDetail(loaded, 2, 30, 90);
    const shown = rowsBetween(frame, "│ Plan ", "See setup");
    expect(shown.join("\n")).toContain("const a = 1;");
    expect(lineWith(frame, "See setup")).toContain("See setup and #1 Fix the login.");
    expect(cellOf(setup, "setup and")?.fg).toBe(app.getState().theme.colours.accent);

    await step(setup, () => app.actions.pushDoc(pageNamed(app, "Same").id));
    const page = await until(setup, () => setup.captureCharFrame().includes("See setup"));
    expect(rowsBetween(page, "│ Plan ", "See setup")).toEqual(shown);
    await pressEscape();
    expect(topTicket(loaded)).toBe(2);

    await pressTab();
    expect(cellOf(setup, "setup and")?.bg).toBe(app.getState().theme.colours.selection);
    await enter();
    expect(app.getState().screens.at(-1)).toEqual(
      expect.objectContaining({ kind: "doc", pageId: pageNamed(app, "Setup").id }),
    );
    await until(setup, () => setup.captureCharFrame().includes("Setup steps"));
    await pressEscape();
    expect(topTicket(loaded)).toBe(2);
    expect(cellOf(setup, "setup and")?.bg).toBe(app.getState().theme.colours.selection);

    await pressTab();
    await enter();
    expect(topTicket(loaded)).toBe(1);
    await pressEscape();
    expect(topTicket(loaded)).toBe(2);
    expect(cellOf(setup, "#1 Fix")?.bg).toBe(app.getState().theme.colours.selection);
  });

  test("a checkbox draws and does not tick by key or click, and the database is untouched", async () => {
    const description = "- [ ] Task one\n- [x] Task two";
    const loaded = await described(description);
    const database = projectDatabasePath(loaded.fixture.id, loaded.fixture.env);
    const { frame, pressTab, press, enter, click, refresh } = await openDetail(loaded, 2);
    expect(frame).toContain("□ Task one");
    const before = databaseHash(database);
    await pressTab();
    await enter();
    await press(" ");
    await click("□ Task one");
    await enter();
    expect(await refresh()).toContain("□ Task one");
    expect(databaseHash(database)).toBe(before);
    expect(loaded.app.getState().project?.tickets[1]?.description).toBe(description);
  });

  test("a description with problems draws, and the detail lists them with lines", async () => {
    const loaded = await described(
      "::: callout tone=loud\nFirst body\n:::\n\n::: callout tone=quiet\nSecond body\n:::",
    );
    const { frame } = await openDetail(loaded, 2);
    expect(frame).toContain("First body");
    expect(frame).toContain("Second body");
    expect(frame).toContain("▲ 2 problems");
    expect(frame).toContain("line 1:");
    expect(frame).toContain("line 5:");
  });

  test("a link inside a closed expander is no focus stop until the expander opens", async () => {
    const loaded = await described("::: details More\nInside [[#1]]\n:::\n\nAfter [[setup]]", [
      { name: "Setup" },
    ]);
    const { app } = loaded;
    const { frame, setup, pressTab, enter } = await openDetail(loaded, 2);
    const selection = app.getState().theme.colours.selection;
    expect(frame).not.toContain("Inside");
    await pressTab();
    expect(cellOf(setup, "▸ More")?.bg).toBe(selection);
    await pressTab();
    expect(cellOf(setup, "setup")?.bg).toBe(selection);
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    expect(cellOf(setup, "▸ More")?.bg).toBe(selection);
    await enter();
    await pressTab();
    expect(cellOf(setup, "#1 Fix")?.bg).toBe(selection);
  });

  test("tab walks the description's stops, then the dependencies, then back to the first stop; shift+tab from the list to the last", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Base" });
      await createTicket(handle, {
        title: "Top",
        description: "[[#1]] then [[#9]]",
        dependsOn: [1],
      });
    });
    const { app } = loaded;
    const { setup, pressTab, arrow, enter } = await openDetail(loaded, 2);
    const selection = app.getState().theme.colours.selection;
    await pressTab();
    expect(cellOf(setup, "#1 Base then")?.bg).toBe(selection);
    await pressTab();
    expect(cellOf(setup, "#9 unknown ticket")?.bg).toBe(selection);
    await pressTab();
    // The list has focus: enter opens the dependency, and the description shows no stop.
    expect(cellOf(setup, "#9 unknown ticket")?.bg).not.toBe(selection);
    await pressTab();
    expect(cellOf(setup, "#1 Base then")?.bg).toBe(selection);
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    await arrow("down");
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    expect(cellOf(setup, "#9 unknown ticket")?.bg).toBe(selection);
    await pressTab();
    await enter();
    expect(topTicket(loaded)).toBe(1);
  });

  test("two keys with no frame between them each see the part the one before moved to", async () => {
    const loaded = await loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Base" });
      await createTicket(handle, { title: "Top", description: "See [[#9]]", dependsOn: [1] });
    });
    const { app } = loaded;
    const { setup, pressTab, pressEscape } = await openDetail(loaded, 2);
    await pressTab();
    expect(cellOf(setup, "#9 unknown ticket")?.bg).toBe(app.getState().theme.colours.selection);
    // Past the last stop to the list, then enter at once: the dependency opens.
    await step(setup, () => {
      setup.mockInput.pressTab();
      setup.mockInput.pressEnter();
    });
    expect(topTicket(loaded)).toBe(1);
    await pressEscape();
    expect(topTicket(loaded)).toBe(2);
    // From the list, two tabs at once come back to it.
    await step(setup, () => {
      setup.mockInput.pressTab();
      setup.mockInput.pressTab();
    });
    await step(setup, () => setup.mockInput.pressEnter());
    expect(topTicket(loaded)).toBe(1);
  });

  test("with no dependencies, tab past the last stop keeps focus in the description and opens nothing", async () => {
    const loaded = await described("[[#1]] and [[#9]]");
    const { app } = loaded;
    const { setup, pressTab } = await openDetail(loaded, 2);
    const selection = app.getState().theme.colours.selection;
    await pressTab();
    await pressTab();
    expect(cellOf(setup, "#9 unknown ticket")?.bg).toBe(selection);
    const screens = app.getState().screens;
    await pressTab();
    expect(app.getState().screens).toBe(screens);
    expect(app.getState().notice).toBeNull();
    await pressTab();
    expect(cellOf(setup, "#1 Fix")?.bg).toBe(selection);
  });

  test("scroll a long description to a link, open it, escape: the detail is back at its scroll and stop", async () => {
    const items = (from: number, count: number) =>
      Array.from({ length: count }, (_, n) => `- Item ${from + n}`).join("\n");
    const loaded = await described(`${items(1, 40)}\n\nGo to [[setup]] now.\n\n${items(41, 20)}`, [
      { name: "Setup", body: "Setup steps" },
    ]);
    const { app } = loaded;
    const { setup, arrow, pressTab, enter, pressEscape } = await openDetail(loaded, 2);
    for (let n = 0; n < 35; n++) await arrow("down");
    await pressTab();
    expect(cellOf(setup, "setup now")?.bg).toBe(app.getState().theme.colours.selection);
    const scrolled = setup.captureCharFrame();
    expect(scrolled).not.toContain("Item 1 ");
    await enter();
    await until(setup, () => setup.captureCharFrame().includes("Setup steps"));
    expect(app.getState().screens.at(-1)?.kind).toBe("doc");
    await pressEscape();
    expect(topTicket(loaded)).toBe(2);
    expect(setup.captureCharFrame()).toBe(scrolled);
    expect(cellOf(setup, "setup now")?.bg).toBe(app.getState().theme.colours.selection);
  });
});

describe("more of the layout", () => {
  test("a long single-line description wraps over several rows with nothing cut, and scrolls", async () => {
    const words = Array.from({ length: 400 }, (_, i) => `w${String(i + 1).padStart(3, "0")}`);
    const loaded = await ticketsProject([{ title: "Wide", description: words.join(" ") }]);
    const { frame, press } = await openDetail(loaded, loaded.ids[0] ?? -1);
    const shown = (text: string) =>
      [...text.matchAll(/w(\d{3})/g)].map((match) => Number(match[1]));
    const first = shown(frame);
    expect(first[0]).toBe(1);
    expect(first.length).toBeGreaterThan(40);
    expect(first).toEqual(first.map((_, i) => i + 1));
    expect(rowOf(frame, "w040")).toBeGreaterThan(rowOf(frame, "w001"));
    const body = lines(frame).filter((line) => /w\d{3}/.test(line));
    expect(body.length).toBeGreaterThan(2);
    expect(body.join("\n")).not.toContain("…");
    const end = shown(await press("END"));
    expect(end.at(-1)).toBe(400);
    expect(end[0]).toBeGreaterThan(1);
    expect(end).toEqual(end.map((_, i) => (end[0] ?? 0) + i));
  });

  test("each dependency row draws its status mark in its category's colour", async () => {
    const loaded = await chain();
    const { frame, setup } = await openDetail(loaded, 3);
    const theme = loaded.app.getState().theme;
    const spans = setup.captureSpans();
    const colourOf = (row: string, mark: string) => {
      const cells = cellColours(spans, rowOf(frame, row));
      return cells[cells.map((cell) => cell.char).lastIndexOf(mark)]?.fg;
    };
    expect(colourOf("#2 Other", "●")).toBe(theme.colours.statusComplete);
    expect(colourOf("#1 Base", "○")).toBe(theme.colours.statusUnstarted);
  });

  test("links that do not fit beside the description scroll, and both groups stay on screen", async () => {
    const many = Array.from({ length: 30 }, (_, i) => i + 1);
    const loaded = await ticketsProject([
      ...spread(30, ["To do"]),
      { title: "Many", dependsOn: many },
      { title: "After", dependsOn: [31] },
    ]);
    const { frame, pressTab, press } = await openDetail(loaded, 31, 24);
    expect(lineWith(frame, "Depends on")).toContain("Depends on 30");
    expect(lineWith(frame, "Blocks")).toContain("Blocks 1");
    expect(frame).toContain("#32 After");
    expect(frame).not.toContain("#30 Ticket 30");
    await pressTab();
    const end = await press("END");
    expect(end).toContain("#30 Ticket 30");
    expect(end).not.toContain("#1 Ticket 1 ");
    expect(end).toContain("#32 After");
  });

  test("a click on the description takes focus back from the list", async () => {
    const loaded = await chain();
    const { frame, pressTab, arrow, setup } = await openDetail(loaded, 3);
    await pressTab();
    expect(topLine(await arrow("down"))).toBe(1);
    await step(setup, () => setup.mockMouse.click(10, rowOf(frame, "line 001")));
    expect(topLine(await arrow("down"))).toBe(2);
  });

  test("a list that loses every dependency gives focus to the description for good", async () => {
    const loaded = await chain();
    const { pressTab, arrow, refresh } = await openDetail(loaded, 3);
    await pressTab();
    await runElsewhere(loaded, ["ticket", "update", "3", "--depends-on", ""]);
    await refresh();
    expect(topLine(await arrow("down"))).toBe(2);
    await runElsewhere(loaded, ["ticket", "update", "3", "--depends-on", "1"]);
    const frame = await refresh();
    expect(frame).toContain("#1 Base");
    expect(topLine(await arrow("down"))).toBe(3);
  });
});

describe("short and resized screens", () => {
  const LINKS = Array.from({ length: 30 }, (_, i) => i + 1);

  /** Ticket 31 with every property, 30 dependencies, one ticket blocked and a comment. */
  async function crowded(): Promise<LoadedApp> {
    const loaded = await ticketsProject(
      [
        ...spread(30, ["To do"]),
        {
          title: "Mid",
          dependsOn: LINKS,
          milestone: "A milestone with a rather long name",
          assignee: "ana",
          tags: ["ui"],
          description: numbered(40),
        },
        { title: "After", dependsOn: [31] },
      ],
      undefined,
      ["A milestone with a rather long name"],
    );
    const handle = loaded.app.getState().project?.handle;
    if (handle === undefined) throw new Error("no project is open");
    await addTicketComment(handle, 31, "A note", "Ada");
    await loaded.app.actions.refresh();
    return loaded;
  }

  async function opened(width: number, height: number) {
    const loaded = await crowded();
    const mounted = await openDetail(loaded, 31, height, width);
    await until(
      mounted.setup,
      () => loaded.app.getState().project?.ticketComments.has(31) === true,
    );
    return mounted;
  }

  test("a resize back from a narrow screen leaves no border around any section", async () => {
    const { setup, press } = await opened(120, 30);
    await press("c");
    const narrow = await step(setup, () => setup.resize(80, 30));
    for (const title of ["Description", "Comments (1)", "New comment"]) {
      expect(narrow).toContain(`┌─${title}`);
    }
    const wide = await step(setup, () => setup.resize(120, 30));
    expect(wide).toContain("A note");
    expect(wide).not.toContain("┌");
    expect(wide).not.toContain("└");
  });

  test("composing at 80x16, every section closes its box above the notice line", async () => {
    const { setup, press } = await opened(80, 16);
    await press("c");
    const frame = await step(setup);
    expect(frame.match(/└/g)?.length).toBe(3);
    expect(lineWith(frame, "Depends on")).toMatch(/\+\d+/);
  });

  test("a short wide screen still shows the tickets it blocks", async () => {
    const { frame } = await opened(100, 16);
    expect(frame).toContain("#32 After");
    expect(frame).not.toContain("Created");
  });

  test("a long milestone gives up cells before the status and the blocker", async () => {
    const { frame } = await opened(60, 30);
    expect(frame).toContain("○ To do · blocked by #1 +29 · ");
  });
});
