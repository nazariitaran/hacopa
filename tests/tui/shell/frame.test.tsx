import { afterEach, describe, expect, test } from "bun:test";
import { type CapturedFrame, rgbToHex } from "@opentui/core";
import { DARK } from "../../../src/core/themes/dark.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { mountTickets, ticketsProject } from "../tickets/helpers.tsx";
import { lines } from "../widgets/helpers.tsx";
import { DRAFT_THEN_PAGE, FILL_THEN_DIALOG } from "./screens.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const NOTICE_COMMANDS: readonly CommandSpec[] = [
  ...APP_COMMANDS,
  {
    id: "test.notice",
    title: "Notice",
    layer: "global",
    keys: ["n"],
    run: (context) => context.app()?.actions.showNotice("noted"),
  },
];

/** The colours of the cells that draw `text` on its line. */
function colourOf(frame: CapturedFrame, text: string): { fg: string; bg: string } | undefined {
  for (const line of frame.lines) {
    const joined = line.spans.map((span) => span.text).join("");
    const at = joined.indexOf(text);
    if (at < 0) continue;
    let column = 0;
    for (const span of line.spans) {
      if (column + span.text.length > at) {
        return { fg: rgbToHex(span.fg), bg: rgbToHex(span.bg) };
      }
      column += span.text.length;
    }
  }
  return undefined;
}

/** The column where the rule's heavy mark starts, a cell before the lit tab's title. */
function markColumn(frame: string): number {
  return frame.split("\n")[1]?.indexOf("━") ?? -1;
}

describe("the shell frame", () => {
  for (const [width, height] of [
    [80, 24],
    [200, 60],
  ] as const) {
    test(`at ${width} by ${height}, the header, the page area, the notice line and the footer are in the frame, and the page takes the rest`, async () => {
      const { app } = await loadedApp(0);
      const { setup } = await mountApp(mount, {
        app,
        screens: FILL_THEN_DIALOG,
        renderer: { width, height },
      });
      await step(setup, () => {
        app.actions.pushScreen("tickets");
        app.actions.pushScreen("docs");
        app.actions.showNotice("a notice");
      });
      const lines = (await step(setup)).split("\n");
      expect(lines[0]).toMatch(/^ demo {2}│ {2}A +$/);
      expect(lines[1]).toMatch(/^─+━+─+$/);
      expect(lines[2]).toStartWith(" ┌");
      expect(lines[height - 3]).toStartWith(" └");
      expect(lines.slice(3, height - 3).every((line) => line.startsWith(" │"))).toBe(true);
      expect(lines.join("\n")).toContain("dialog 2");
      expect(lines[height - 2]).toMatch(/^ a notice +$/);
      expect(footerOf(lines.join("\n"))).toContain("esc Back");
      expect(lines[height - 1]).toContain("q Quit");
    });
  }

  test("with no project and no screen, the header and the page area are empty", async () => {
    const { setup } = await mountApp(mount, { renderer: { width: 40, height: 8 } });
    const lines = setup.captureCharFrame().split("\n");
    expect(lines[0]).toMatch(/^ +$/);
    expect(lines[1]).toMatch(/^─+$/);
    expect(lines[2]).toMatch(/^ +$/);
  });
});

describe("the header", () => {
  test("selects the tab of the page on show; a click on a tab opens its page", async () => {
    const { app } = await loadedApp(0);
    const { setup } = await mountApp(mount, { app, renderer: { width: 41, height: 8 } });
    const shown = await step(setup, () => app.actions.pushScreen("tickets"));
    const spans = setup.captureSpans();
    expect(colourOf(spans, "Tickets")).toEqual({
      fg: DARK.colours.text,
      bg: DARK.colours.background,
    });
    expect(colourOf(spans, "Docs")?.fg).toBe(DARK.colours.mutedText);
    expect(colourOf(spans, "━")?.fg).toBe(DARK.colours.accent);
    expect(markColumn(shown)).toBe((shown.split("\n")[0]?.indexOf("Tickets") ?? 0) - 1);

    const docsAt = shown.split("\n")[0]?.indexOf("Docs") ?? -1;
    const frame = await step(setup, () => setup.mockMouse.click(docsAt, 0));
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs"]);
    expect(frame.split("\n")[2]).toContain("Pages");
    expect(colourOf(setup.captureSpans(), "Docs")?.fg).toBe(DARK.colours.text);
    expect(colourOf(setup.captureSpans(), "Tickets")?.fg).toBe(DARK.colours.mutedText);
    expect(markColumn(frame)).toBe(docsAt - 1);
  });

  test("a screen pushed over a page keeps that page's tab lit and names itself at the header's right, which an overlay leaves", async () => {
    const loaded = await ticketsProject([{ title: "Fix the parser", status: "To do" }]);
    const { setup, enter, press, pressEscape } = await mountTickets(mount, loaded, {
      width: 80,
      height: 24,
      view: "table",
    });
    const page = setup.captureCharFrame();
    const ticketsAt = lines(page)[0]?.indexOf("Tickets") ?? -1;
    expect(lines(page)[0]).toStartWith(" demo  │  Tickets");
    expect(lines(page)[0]).toEndWith("Board   Table   Backlog");
    expect(markColumn(page)).toBe(ticketsAt - 1);
    const detail = await enter();
    expect(lines(detail)[0]).toMatch(/^ demo {2}│ {2}Tickets .* ‹ #1 Fix the parser$/);
    expect(lines(detail)[0]).not.toContain("Backlog");
    expect(markColumn(detail)).toBe(ticketsAt - 1);
    const lit = { fg: DARK.colours.text, bg: DARK.colours.background };
    expect(colourOf(setup.captureSpans(), "Tickets")).toEqual(lit);
    expect(colourOf(setup.captureSpans(), "Docs")?.fg).toBe(DARK.colours.mutedText);
    const help = await press("?");
    expect(help).toContain("Help");
    expect(lines(help)[0]).toEndWith(" ‹ #1 Fix the parser");
    expect(markColumn(help)).toBe(ticketsAt - 1);
    expect(colourOf(setup.captureSpans(), "Tickets")).toEqual(lit);
    await pressEscape();
    await pressEscape();
    expect(lines(setup.captureCharFrame())[0]).not.toContain("‹");
    expect(lines(setup.captureCharFrame())[0]).toEndWith("Backlog");
  });

  test("shift+m, shift+d and shift+i open their pages from the Tickets page, and a page key does nothing while a text field has focus", async () => {
    const loaded = await ticketsProject([{ title: "Fix the parser", status: "To do" }]);
    const { app } = loaded;
    const { press } = await mountTickets(mount, loaded, {
      width: 80,
      height: 24,
      view: "table",
    });
    const kinds = () => app.getState().screens.map((screen) => screen.kind);
    for (const [key, page] of [
      ["M", "milestones"],
      ["D", "docs"],
      ["I", "inbox"],
      ["P", "plans"],
      ["T", "tickets"],
    ] as const) {
      await press(key, { shift: true });
      expect(kinds()).toEqual([page]);
    }
    await press("/");
    const frame = await press("M", { shift: true });
    expect(kinds()).toEqual(["tickets"]);
    expect(app.getState().ticketTable.filter).toBe("M");
    expect(frame).toContain("Filter ┃M");
  });

  test("the page commands open each page, from a page or from under help, but not over a dialog", async () => {
    const { app } = await loadedApp(0);
    const { setup, keymap } = await mountApp(mount, { app });
    const kinds = () => app.getState().screens.map((screen) => screen.kind);
    await step(setup, () => keymap.dispatchCommand("page.docs"));
    expect(kinds()).toEqual(["docs"]);
    await step(setup, () => keymap.dispatchCommand("page.tickets"));
    expect(kinds()).toEqual(["tickets"]);
    await step(setup, () => app.actions.pushScreen("help"));
    await step(setup, () => keymap.dispatchCommand("page.docs"));
    expect(kinds()).toEqual(["docs"]);
    // A dialog is answered by its own keys: a page key leaves it waiting.
    await step(setup, () => app.actions.pushScreen("dialog"));
    await step(setup, () => keymap.dispatchCommand("page.tickets"));
    expect(kinds()).toEqual(["docs", "dialog"]);
  });

  test("with no project open there are no tabs, and the page commands leave the start page", async () => {
    const { setup, app, keymap } = await mountApp(mount, { renderer: { width: 60, height: 20 } });
    await step(setup, () => app.actions.showStart());
    const frame = await step(setup, () => keymap.dispatchCommand("page.docs"));
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["start"]);
    expect(frame.split("\n")[0]).toMatch(/^ +$/);
    expect(frame.split("\n")[1]).toMatch(/^─+$/);
    expect(frame).not.toContain("Tickets");
  });
});

describe("the notice line", () => {
  test("shows the notice until the next key, which still runs its command", async () => {
    const { setup, app } = await mountApp(mount, { commands: NOTICE_COMMANDS });
    await step(setup, () => app.actions.showNotice("first"));
    expect(app.getState().notice).toBe("first");

    const shown = await step(setup, () => setup.mockInput.pressKey("n"));
    expect(app.getState().notice).toBe("noted");
    expect(shown).toContain("noted");

    const cleared = await step(setup, () => setup.mockInput.pressKey("x"));
    expect(app.getState().notice).toBeNull();
    expect(cleared).not.toContain("noted");
  });

  test("a key typed into a field clears it too", async () => {
    const { setup, app } = await mountApp(mount, { screens: DRAFT_THEN_PAGE });
    await step(setup, () => {
      app.actions.pushScreen("tickets");
      app.actions.showNotice("first");
    });
    const frame = await step(setup, () => setup.mockInput.pressKey("a"));
    expect(app.getState().notice).toBeNull();
    expect(frame).toContain("draft=a");
  });

  test("draws an error notice in the error colour and any other in the text colour", async () => {
    const { setup, app } = await mountApp(mount);
    await step(setup, () => app.actions.showNotice("it failed", "error"));
    expect(colourOf(setup.captureSpans(), "it failed")?.fg).toBe(DARK.colours.error);
    await step(setup, () => app.actions.showNotice("saved"));
    expect(colourOf(setup.captureSpans(), "saved")?.fg).toBe(DARK.colours.text);
  });

  test("strips escape sequences from the notice", async () => {
    const { setup, app } = await mountApp(mount);
    const frame = await step(setup, () => app.actions.showNotice("a \x1b[31mred\x1b[0m word"));
    expect(frame).toContain("a red word");
  });
});
