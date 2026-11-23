import { afterEach, beforeEach, describe, expect, test } from "bun:test";
import { DARK } from "../../../src/core/themes/dark.ts";
import { layerKind } from "../../../src/tui/commands/registry.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { columnOf, lineWith, rowOf, strayColours } from "../widgets/helpers.tsx";
import { boxRows, kinds, mountPages, pageRan } from "./command-lists.tsx";

const mount = mountPerTest();

afterEach(closeHandles);

beforeEach(() => {
  pageRan.length = 0;
});

function openHelp(setup: Mounted): Promise<string> {
  return step(setup, () => setup.mockInput.pressKey("?"));
}

describe("help", () => {
  test("lists every command of the active layers with its current binding, a rebound one included, grouped by layer", async () => {
    const harness = await mountPages(mount, {
      keyBindings: { "app.refresh": ["ctrl+g"], "test.go": ["h"] },
    });
    const { setup, app, registry } = harness;
    await step(setup, () => app.actions.pushScreen("docs"));
    const frame = await openHelp(setup);
    expect(kinds(harness)).toEqual(["tickets", "docs", "help"]);
    const rows = boxRows(frame, "Help");
    expect(rows).toEqual([
      "› Other",
      "h  Go elsewhere",
      "Idle",
      "Screens",
      "escape  Back",
      "General",
      "q, ctrl+c  Quit",
      "ctrl+g  Refresh",
      "ctrl+k  Commands",
      "?  Help",
      "Tickets",
      "Docs",
      ",  Settings",
    ]);
    const active = new Set(["page:other", "stack", "global"]);
    for (const spec of registry.commands) {
      if (layerKind(spec.layer) === "field" || spec.layer === "page:selection") continue;
      const listed = rows.some((row) => row === spec.title || row.endsWith(`  ${spec.title}`));
      expect(`${spec.id} ${listed}`).toBe(`${spec.id} ${active.has(spec.layer)}`);
    }
  });

  test("? opens it and closes it again, and escape closes it", async () => {
    const harness = await mountPages(mount);
    const { setup, clock } = harness;
    await openHelp(setup);
    expect(pageRan).toEqual([]);
    await openHelp(setup);
    expect(kinds(harness)).toEqual(["tickets"]);
    await openHelp(setup);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(kinds(harness)).toEqual(["tickets"]);
  });

  test("its list scrolls with the arrow keys when it is taller than the screen", async () => {
    const harness = await mountPages(mount);
    const { setup } = harness;
    await step(setup, () => setup.renderer.resize(70, 9));
    await openHelp(setup);
    let frame = "";
    for (let row = 0; row < 8; row++) {
      frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    }
    const last = boxRows(frame, "Help").at(-1) ?? "";
    expect(last).toStartWith("›");
    expect(last).toContain("Docs");
  });

  test("lists Copy while there is a selection on the screen", async () => {
    const harness = await mountPages(mount);
    const { setup, app } = harness;
    const page = await step(setup, () => app.actions.showPage("docs"));
    const y = rowOf(page, "other page");
    const x = columnOf(lineWith(page, "other page"), "other page");
    await step(setup, () => setup.mockMouse.drag(x, y, x + 4, y));
    await step(setup);
    const rows = boxRows(await openHelp(setup), "Help");
    expect(rows.slice(0, 2)).toEqual(["› Selection", "ctrl+c  Copy"]);
    expect(rows).toContain("q  Quit");
  });

  test("it and the palette draw only the theme's colours", async () => {
    const { setup, clock } = await mountPages(mount);
    await openHelp(setup);
    expect(strayColours(setup.captureSpans(), DARK)).toEqual([]);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
    await step(setup, () => setup.mockInput.typeText("e"));
    expect(strayColours(setup.captureSpans(), DARK)).toEqual([]);
  });
});
