import { afterEach, describe, expect, test } from "bun:test";
import { type CapturedFrame, rgbToHex } from "@opentui/core";
import { DARK } from "../../../src/core/themes/dark.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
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
      expect(lines[0]).toStartWith("┌─hacopa─");
      expect(lines[1]).toMatch(/^│ demo +A +│$/);
      expect(lines[2]).toStartWith("│ ┌");
      expect(lines[height - 4]).toStartWith("│ └");
      expect(lines.slice(3, height - 4).every((line) => line.startsWith("│ │"))).toBe(true);
      expect(lines.join("\n")).toContain("dialog 2");
      expect(lines[height - 3]).toMatch(/^│ a notice +│$/);
      expect(footerOf(lines.join("\n"))).toContain("escape Back");
      expect(lines[height - 2]).toContain("q Quit");
      expect(lines[height - 1]).toStartWith("└");
    });
  }

  test("with no project and no screen, the header and the page area are empty", async () => {
    const { setup } = await mountApp(mount, { renderer: { width: 40, height: 8 } });
    const lines = setup.captureCharFrame().split("\n");
    expect(lines[1]).toMatch(/^│ +│$/);
    expect(lines[2]).toMatch(/^│ +│$/);
  });
});

describe("the header", () => {
  test("selects the tab of the page on show; a click on a tab opens its page", async () => {
    const { app } = await loadedApp(0);
    const { setup } = await mountApp(mount, { app, renderer: { width: 40, height: 8 } });
    await step(setup, () => app.actions.pushScreen("tickets"));
    const spans = setup.captureSpans();
    expect(colourOf(spans, "Tickets")).toEqual({
      fg: DARK.colours.text,
      bg: DARK.colours.selection,
    });
    expect(colourOf(spans, "Docs")?.fg).toBe(DARK.colours.mutedText);

    const docsAt = setup.captureCharFrame().split("\n")[1]?.indexOf("Docs") ?? -1;
    const frame = await step(setup, () => setup.mockMouse.click(docsAt, 1));
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs"]);
    expect(frame.split("\n")[2]).toContain("Docs");
    expect(colourOf(setup.captureSpans(), "Docs")?.bg).toBe(DARK.colours.selection);
  });

  test("the page commands open each page, from a page or from under an overlay", async () => {
    const { app } = await loadedApp(0);
    const { setup, keymap } = await mountApp(mount, { app });
    const kinds = () => app.getState().screens.map((screen) => screen.kind);
    await step(setup, () => keymap.dispatchCommand("page.docs"));
    expect(kinds()).toEqual(["docs"]);
    await step(setup, () => keymap.dispatchCommand("page.tickets"));
    expect(kinds()).toEqual(["tickets"]);
    await step(setup, () => app.actions.pushScreen("dialog"));
    await step(setup, () => keymap.dispatchCommand("page.docs"));
    expect(kinds()).toEqual(["docs"]);
  });

  test("with no project open there are no tabs, and the page commands leave the start page", async () => {
    const { setup, app, keymap } = await mountApp(mount, { renderer: { width: 60, height: 20 } });
    await step(setup, () => app.actions.showStart());
    const frame = await step(setup, () => keymap.dispatchCommand("page.docs"));
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["start"]);
    expect(frame.split("\n")[1]).toMatch(/^│ +│$/);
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
