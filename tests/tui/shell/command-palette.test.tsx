import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { mkdtempSync } from "node:fs";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import { createLogger } from "../../../src/log/logger.ts";
import { createPage, setPageArchived } from "../../../src/service/pages.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { availableCommands } from "../../../src/tui/commands/available.ts";
import { openAppState, type TuiPlace } from "../../../src/tui/main.tsx";
import { commandListOf } from "../../../src/tui/shell/command-lists.ts";
import { confirm } from "../../../src/tui/shell/dialogs.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { freshHome, workFolder } from "../../workspace.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { cursorLine } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, screenKinds } from "../state/helpers.ts";
import { mountTickets, ticketsProject } from "../tickets/helpers.tsx";
import { columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";
import {
  boxRows,
  helpBoxRows,
  listedKeys,
  mountPages,
  mountStatusList,
  mountThemeSelect,
  pageRan,
  runContext,
  TREE_PAGES,
} from "./command-lists.tsx";

const mount = mountPerTest();

afterEach(closeHandles);

beforeEach(() => {
  pageRan.length = 0;
});

function openPalette(setup: Mounted): Promise<string> {
  return step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
}

/** A project with tickets, a page, a milestone and a plan, over the Tickets page. */
async function mountThings() {
  const loaded = await ticketsProject(
    [
      { title: "Fix the parser", status: "To do" },
      { title: "Draw the board", status: "To do", milestone: "Beta" },
    ],
    [],
    ["Beta"],
  );
  await createPage(loaded.handle, { name: "Guide", body: "Hi" });
  await createPlan(loaded.handle, { name: "Launch" });
  await loaded.app.actions.refresh();
  return { loaded, ...(await mountTickets(mount, loaded, { width: 100, height: 30 })) };
}

describe("the command palette", () => {
  test("ctrl+k opens it over the page with the commands that can run there, each with its key", async () => {
    const harness = await mountPages(mount);
    const frame = await openPalette(harness.setup);
    expect(screenKinds(harness)).toEqual(["tickets", "palette"]);
    const rows = boxRows(frame, "Commands");
    expect(rows[0]).toBe("┃Type a command, a #ticket or a name");
    expect(rows[1]).toStartWith("› ");
    for (const row of ["Refresh  ctrl+r", "Docs  ⇧d", "Settings  ,", "Mark  m"]) {
      expect(rows.map((each) => each.replace("› ", ""))).toContain(row);
    }
    expect(rows.some((row) => /Back|Go elsewhere/.test(row))).toBe(false);
    // The page's own commands come after the global ones.
    expect(rows.at(-1)).toBe("Mark  m");
  });

  test("a typed query also finds the project's tickets by #id or title, pages, milestones and plans, each with its kind; an empty one lists no ticket", async () => {
    const { setup, pressEscape } = await mountThings();
    const rowsFor = async (query: string) => {
      await openPalette(setup);
      const frame = await step(setup, () => setup.mockInput.typeText(query));
      const rows = boxRows(frame, "Commands").slice(1);
      await pressEscape();
      return rows;
    };
    await openPalette(setup);
    const empty = boxRows(setup.captureCharFrame(), "Commands");
    expect(empty.some((row) => /(ticket|page|milestone|plan)$/.test(row))).toBe(false);
    await pressEscape();
    expect(await rowsFor("#2")).toEqual(["› #2 Draw the board  ticket"]);
    expect(await rowsFor("parser")).toEqual(["› #1 Fix the parser  ticket"]);
    expect(await rowsFor("guide")).toEqual(["› Guide  page"]);
    expect(await rowsFor("beta")).toEqual(["› Beta  milestone"]);
    expect(await rowsFor("launch")).toEqual(["› Launch  plan"]);
    expect(await rowsFor("zzz")).toEqual(["Nothing matches"]);
  });

  test("an archived page is not found", async () => {
    const { loaded, setup, pressEscape } = await mountThings();
    await setPageArchived(loaded.handle, "Guide", true);
    await loaded.app.actions.refresh();
    await openPalette(setup);
    const frame = await step(setup, () => setup.mockInput.typeText("guide"));
    expect(boxRows(frame, "Commands").slice(1)).toEqual(["Nothing matches"]);
    await pressEscape();
  });

  test("enter on a ticket opens its detail over the page that was under the palette", async () => {
    const { setup, enter, pressEscape } = await mountThings();
    await openPalette(setup);
    await step(setup, () => setup.mockInput.typeText("#2"));
    const underTickets = (shown: string) =>
      lines(shown)[1]?.indexOf("━") === (lines(shown)[0]?.indexOf("Tickets") ?? 0) - 1;
    const frame = await enter();
    expect(frame).toContain("#2 Draw the board");
    expect(underTickets(frame)).toBe(true);
    await pressEscape();
    await openPalette(setup);
    await step(setup, () => setup.mockInput.typeText("guide"));
    const doc = await enter();
    expect(lines(doc)[0]).toEndWith(" ‹ Tickets");
    expect(doc).toContain("─Guide─");
    expect(underTickets(doc)).toBe(true);
  });

  test("the footer shows ctrl+k for it, where the terminal reports the command key too, and ? for help", async () => {
    for (const host of [{}, { platform: "macos", super: "supported" } as const]) {
      const { setup } = await mountApp(mount, { host, renderer: { width: 80, height: 10 } });
      const footer = footerOf(setup.captureCharFrame());
      expect(footer).toContain("ctrl+k Commands");
      expect(footer).toMatch(/(^| )\? /);
      expect(footer).not.toContain("cmd+k");
    }
  });

  test("typing ref puts Refresh first; enter runs it and closes the palette", async () => {
    const harness = await mountPages(mount);
    const { setup, ran } = harness;
    await openPalette(setup);
    const frame = await step(setup, () => setup.mockInput.typeText("ref"));
    expect(boxRows(frame, "Commands")[1]).toBe("› Refresh  ctrl+r");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(ran).toEqual(["refresh"]);
    expect(screenKinds(harness)).toEqual(["tickets"]);
  });

  test("a click on a row runs or opens it and closes the palette, as enter does", async () => {
    const { loaded, setup } = await mountThings();
    const click = (text: string) => {
      const frame = setup.captureCharFrame();
      return step(setup, () =>
        setup.mockMouse.click(columnOf(lineWith(frame, text), text), rowOf(frame, text)),
      );
    };
    await openPalette(setup);
    await click("Refresh");
    expect(screenKinds(loaded)).toEqual(["tickets"]);
    await openPalette(setup);
    await step(setup, () => setup.mockInput.typeText("guide"));
    const doc = await click("Guide");
    expect(lines(doc)[0]).toEndWith(" ‹ Tickets");
    expect(doc).toContain("─Guide─");
    expect(screenKinds(loaded)).toEqual(["tickets", "doc"]);
  });

  test("a command of a layer that is not active is not listed, nor the focused list's cursor moves", async () => {
    const harness = await mountPages(mount);
    const { setup, app, clock } = harness;
    let rows = boxRows(await openPalette(setup), "Commands");
    for (const title of ["Up", "Down", "First", "Last", "Go elsewhere", "Back", "Commands"]) {
      expect(rows.some((row) => row.includes(title))).toBe(false);
    }

    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    await step(setup, () => app.actions.pushScreen("docs"));
    // The list is taller than the palette here, so its rows end in the scroll bar's column.
    rows = boxRows(await openPalette(setup), "Commands").map((row) => row.replace(/ *[█▄▀]$/, ""));
    expect(rows).toContain("Back  esc");
    expect(rows).toContain("Go elsewhere  g");
    expect(rows.some((row) => row.includes("Mark"))).toBe(false);
  });

  test("letters typed in the palette run no command", async () => {
    const harness = await mountPages(mount);
    const { setup, ran } = harness;
    await openPalette(setup);
    const frame = await step(setup, () => setup.mockInput.typeText("q?m"));
    expect(ran).toEqual([]);
    expect(pageRan).toEqual([]);
    expect(screenKinds(harness)).toEqual(["tickets", "palette"]);
    expect(boxRows(frame, "Commands")[0]).toBe("┃q?m");
  });

  test("down moves the cursor while typing, and the chosen command acts on the screen under the palette", async () => {
    const harness = await mountPages(mount);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("docs"));
    await openPalette(setup);
    let frame = await step(setup, () => setup.mockInput.typeText("s"));
    const back = boxRows(frame, "Commands").indexOf("Back  esc");
    expect(back).toBeGreaterThan(1);
    for (let row = 1; row < back; row++) {
      frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    }
    expect(boxRows(frame, "Commands")[back]).toBe("› Back  esc");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(screenKinds(harness)).toEqual(["tickets"]);
  });

  test("a page command runs from it, and one with nothing to do only closes it", async () => {
    const harness = await mountPages(mount);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("docs"));
    await openPalette(setup);
    await step(setup, () => setup.mockInput.typeText("go"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(pageRan).toEqual(["go"]);
    await openPalette(setup);
    await step(setup, () => setup.mockInput.typeText("idle"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(screenKinds(harness)).toEqual(["tickets", "docs"]);
    expect(app.getState().notice).toBeNull();
  });

  test("escape closes it, and the page's list takes the keys again", async () => {
    const harness = await mountPages(mount);
    const { setup, clock } = harness;
    await openPalette(setup);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(screenKinds(harness)).toEqual(["tickets"]);
    const frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(cursorLine(frame)).toContain("ticket 2");
  });

  test("a rebound key opens it", async () => {
    const harness = await mountPages(mount, { keyBindings: { "palette.open": ["ctrl+p"] } });
    const { setup } = harness;
    await openPalette(setup);
    expect(screenKinds(harness)).toEqual(["tickets"]);
    await step(setup, () => setup.mockInput.pressKey("p", { ctrl: true }));
    expect(screenKinds(harness)).toEqual(["tickets", "palette"]);
  });

  test("escape over a page with nothing to focus leaves the global keys working", async () => {
    const harness = await mountPages(mount);
    const { setup, app, clock, ran } = harness;
    await step(setup, () => app.actions.showPage("docs"));
    await openPalette(setup);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(screenKinds(harness)).toEqual(["docs"]);
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    await step(setup, () => setup.mockInput.pressKey("q"));
    expect(ran).toEqual(["quit"]);
  });

  test("over the status list it lists the list's commands, and add status runs the list's add", async () => {
    const harness = await mountStatusList(mount);
    const { setup } = harness;
    await openPalette(setup);
    const frame = await step(setup, () => setup.mockInput.typeText("add status"));
    expect(boxRows(frame, "Commands")[1]).toBe("› Add status  a");
    const after = await step(setup, () => setup.mockInput.pressEnter());
    expect(screenKinds(harness)).toEqual(["tickets", "settings", "dialog"]);
    expect(after).toContain("Add a status");
  });

  test("over the status list it leaves out the table's cursor moves", async () => {
    const { setup, app } = await mountStatusList(mount);
    await openPalette(setup);
    const palette = app.getState().screens.at(-1)?.id ?? -1;
    const listed = (commandListOf(app, palette) ?? []).map(({ spec }) => spec.id);
    expect(listed).toContain("statuses.remove");
    expect(listed.filter((id) => /^(rows|tree)\./.test(id))).toEqual([]);
  });

  test("over an open select it leaves out the select's choose and close, which closing the list stops", async () => {
    const harness = await mountThemeSelect(mount);
    const { setup, keymap, app } = harness;
    await step(setup, () => setup.mockInput.pressEnter());
    const active = keymap.getCommandEntries({ visibility: "active" }).map((e) => e.command.name);
    expect(active).toEqual(expect.arrayContaining(["select.choose", "select.close"]));
    await openPalette(setup);
    expect(screenKinds(harness)).toEqual(["tickets", "settings", "palette"]);
    const listed = Object.keys(listedKeys(app));
    expect(listed).toContain("form.next");
    expect(listed.filter((id) => id.startsWith("select."))).toEqual([]);
  });

  test("over the Theme select, the form's keys hide the page's and the stack's", async () => {
    const harness = await mountThemeSelect(mount);
    await openPalette(harness.setup);
    expect(listedKeys(harness.app)).toMatchObject({
      "select.open": ["enter", "space"],
      "form.next": ["tab"],
      "form.previous": ["⇧tab"],
      "form.cancel": ["esc"],
      "settings.next": [],
      "settings.previous": [],
      "screen.back": [],
    });
  });

  test("in a confirm dialog, the focused button's enter hides the dialog's accept key", async () => {
    const harness = await mountPages(mount);
    const { setup, app } = harness;
    await step(setup, () => void confirm(app, { title: "Delete ticket 1?" }));
    await step(setup);
    await openPalette(setup);
    expect(screenKinds(harness)).toEqual(["tickets", "dialog", "palette"]);
    expect(listedKeys(app)).toMatchObject({
      "button.press": ["enter", "space"],
      "dialog.accept": [],
      "dialog.cancel": ["esc"],
    });
  });

  test("over a focused tree it leaves out the tree's open and close", async () => {
    const harness = await mountPages(mount, undefined, TREE_PAGES);
    const { setup, keymap, app } = harness;
    const active = keymap.getCommandEntries({ visibility: "active" }).map((e) => e.command.name);
    expect(active).toEqual(expect.arrayContaining(["tree.open", "tree.close"]));
    await openPalette(setup);
    const listed = Object.keys(listedKeys(app));
    expect(listed).toContain("app.quit");
    expect(listed.filter((id) => /^(tree|rows)\./.test(id))).toEqual([]);
  });

  test("its own layer is active while it is open, and never listed", async () => {
    const harness = await mountPages(mount);
    await openPalette(harness.setup);
    const active = harness.keymap
      .getCommandEntries({ visibility: "active" })
      .map((e) => e.command.name);
    expect(active).toEqual(
      expect.arrayContaining(["palette.up", "palette.choose", "palette.close"]),
    );
    const listed = availableCommands(runContext(harness)).map(({ spec }) => spec.id);
    expect(listed.filter((id) => id.startsWith("palette."))).toEqual([]);
  });

  for (const page of ["tickets", "docs"] as const) {
    test(`Help chosen from it runs once it has gone, and lists the ${page} page's commands and the global ones`, async () => {
      const harness = await mountPages(mount);
      const { setup, app } = harness;
      if (page === "docs") await step(setup, () => app.actions.showPage("docs"));
      await openPalette(setup);
      await step(setup, () => setup.mockInput.typeText("help"));
      const frame = await step(setup, () => setup.mockInput.pressEnter());
      expect(screenKinds(harness)).toEqual([page, "help"]);
      const rows = helpBoxRows(frame);
      expect(rows).toContain(page === "tickets" ? "m  Mark" : "g  Go elsewhere");
      expect(rows).toContain("q, ctrl+c  Quit");
      expect(rows).toContain("ctrl+k  Commands");
    });
  }
});

describe("over the start page", () => {
  const started: AppStore[] = [];
  afterEach(async () => {
    for (const app of started.splice(0)) await app.getState().project?.handle.close();
  });

  /** The start page, which `runTui()` no longer opens, in a folder that opens no project. */
  async function startPage() {
    const home = freshHome();
    const place: TuiPlace = { cwd: workFolder("repo"), env: { HACOPA_HOME: home } };
    const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
    const app = await openAppState(place, null, log);
    started.push(app);
    const clock = new ManualClock();
    const harness = await mountApp(mount, { app, renderer: { clock, width: 80, height: 30 } });
    const pressEscape = async () => {
      harness.setup.mockInput.pressEscape();
      await step(harness.setup, () => clock.advance(20));
    };
    return { ...harness, pressEscape };
  }

  test("ctrl+k in the name field does not open the palette", async () => {
    const harness = await startPage();
    expect(screenKinds(harness)).toEqual(["start"]);
    expect(harness.setup.renderer.currentFocusedEditor).not.toBeNull();
    await openPalette(harness.setup);
    expect(screenKinds(harness)).toEqual(["start"]);
  });

  test("help run with the name field focused lists the form's keys but not the field's copy, cut and paste", async () => {
    const harness = await startPage();
    const { setup, keymap, registry } = harness;
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    const active = keymap.getCommandEntries({ visibility: "active" }).map((e) => e.command.name);
    expect(active).toEqual(expect.arrayContaining(["field.copy", "field.cut", "field.paste"]));
    const help = registry.commands.find((spec) => spec.id === "help.open");
    const frame = await step(setup, () => help?.run(runContext(harness)));
    expect(screenKinds(harness)).toEqual(["start", "help"]);
    const rows = helpBoxRows(frame);
    expect(rows.slice(0, 2)).toEqual(["Form", "tab  Next field"]);
    expect(rows.some((row) => /\b(Copy|Cut|Paste)$/.test(row))).toBe(false);
  });

  test("with no project, the palette and help leave out the pages, which cannot open", async () => {
    const harness = await startPage();
    const { setup } = harness;
    await harness.pressEscape();
    const palette = boxRows(await openPalette(setup), "Commands");
    expect(screenKinds(harness)).toEqual(["start", "palette"]);
    expect(palette).toContain("Settings  ,");
    expect(palette).toContain("Next part  tab");
    expect(palette.some((row) => /Tickets|Milestones|Plans|Docs|Inbox/.test(row))).toBe(false);
    await harness.pressEscape();
    const help = helpBoxRows(await step(setup, () => setup.mockInput.pressKey("?")));
    expect(screenKinds(harness)).toEqual(["start", "help"]);
    expect(help.some((row) => /Tickets|Docs/.test(row))).toBe(false);
    expect(help).toContain("ctrl+k  Commands");
  });
});
