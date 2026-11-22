import { beforeEach, describe, expect, test } from "bun:test";
import type { ScrollBoxRenderable } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import type { AppKeymap } from "../../../src/tui/commands/keymap.ts";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { mountApp } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import {
  DRAFT_THEN_PAGE,
  LIST_THEN_DIALOG,
  LIST_THEN_PAGE,
  ran,
  SCREEN_COMMANDS,
} from "./screens.tsx";

const mount = mountPerTest();

beforeEach(() => {
  ran.length = 0;
});

async function mountStack(screens: ScreenSet) {
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    commands: SCREEN_COMMANDS,
    screens,
    renderer: { clock, width: 40, height: 16 },
  });
  const { setup } = harness;
  const press = (key: string) => step(setup, () => setup.mockInput.pressKey(key));
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { ...harness, press, pressEscape };
}

function list(harness: { setup: Mounted }): ScrollBoxRenderable {
  return harness.setup.renderer.root.findDescendantById("list") as ScrollBoxRenderable;
}

function activeLayers(keymap: AppKeymap): string[] {
  const layers = keymap
    .getCommandEntries({ visibility: "active" })
    .map((entry) => String(entry.command.layer));
  return [...new Set(layers)].sort();
}

describe("a covered screen", () => {
  test("keeps its cursor on row 5 and its scroll position through a push and a pop", async () => {
    const harness = await mountStack(LIST_THEN_PAGE);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    for (let i = 0; i < 4; i++) await harness.press("j");
    await step(setup, () => setup.mockMouse.scroll(10, 5, "down"));
    const scrolled = list(harness).scrollTop;
    const before = await step(setup);
    expect(scrolled).toBeGreaterThan(0);
    expect(before).toContain("> row 5");
    expect(before).not.toContain(" row 1 ");

    const covered = await step(setup, () => app.actions.pushScreen("docs"));
    expect(covered).toContain("other page");
    expect(covered).not.toContain("row 5");

    const after = await harness.pressEscape();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(list(harness).scrollTop).toBe(scrolled);
    expect(after).toBe(before);
  });

  test("keeps its unsaved input, and takes no keys while covered", async () => {
    const harness = await mountStack(DRAFT_THEN_PAGE);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    for (const letter of "draft") await harness.press(letter);
    expect(await step(setup)).toContain("draft=draft");

    await step(setup, () => app.actions.pushScreen("docs"));
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    await harness.press("x");
    const back = await harness.pressEscape();
    expect(back).toContain("draft=draft");
    expect(back).not.toContain("draft=draftx");
    expect(await harness.press("s")).toContain("draft=drafts");
  });
});

describe("an overlay", () => {
  test("is drawn over the page, which shows around it", async () => {
    const harness = await mountStack(LIST_THEN_DIALOG);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    const frame = await step(setup, () => app.actions.pushScreen("docs"));
    expect(frame).toContain("dialog 2");
    expect(frame).toContain("> row 1");
    expect(frame).toContain("  row 6");
  });

  test("takes the keys: a key bound in the page below does nothing while it is open", async () => {
    const harness = await mountStack(LIST_THEN_DIALOG);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    await harness.press("m");
    expect(ran).toEqual(["mark"]);

    await step(setup, () => app.actions.pushScreen("docs"));
    await harness.press("m");
    const frame = await harness.press("j");
    expect(ran).toEqual(["mark"]);
    expect(frame).toContain("> row 1");
    await harness.press("o");
    expect(ran).toEqual(["mark", "ok"]);

    await harness.pressEscape();
    await harness.press("m");
    expect(ran).toEqual(["mark", "ok", "mark"]);
    expect(await harness.press("j")).toContain("> row 2");
  });

  test("of two, one escape closes the top one only, and escape on the last screen does nothing", async () => {
    const harness = await mountStack(LIST_THEN_DIALOG);
    const { setup, app } = harness;
    await step(setup, () => {
      app.actions.pushScreen("tickets");
      app.actions.pushScreen("docs");
      app.actions.pushScreen("docs");
    });
    const both = await step(setup);
    expect(both).toContain("dialog 2");
    expect(both).toContain("dialog 3");

    const one = await harness.pressEscape();
    expect(app.getState().screens).toHaveLength(2);
    expect(one).toContain("dialog 2");
    expect(one).not.toContain("dialog 3");

    await harness.pressEscape();
    const last = await harness.pressEscape();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(last).toContain("> row 1");
  });
});

describe("the key layers", () => {
  test("only the top screen's layer is active, and Back only over another screen", async () => {
    const harness = await mountStack(LIST_THEN_DIALOG);
    const { setup, app, keymap } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    expect(activeLayers(keymap)).toEqual(["global", "page:list"]);
    await step(setup, () => app.actions.pushScreen("docs"));
    expect(activeLayers(keymap)).toEqual(["global", "overlay:dialog", "page:stack"]);
  });

  test("after 20 pushes and pops, the active layers and the registered commands are as at the start", async () => {
    const harness = await mountStack(LIST_THEN_DIALOG);
    const { setup, app, keymap } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    const layers = activeLayers(keymap);
    const registered = keymap.getCommandEntries({ visibility: "registered" }).length;
    for (let i = 0; i < 20; i++) {
      await step(setup, () => app.actions.pushScreen(i % 2 === 0 ? "docs" : "tickets"));
      if (i % 3 === 0) await harness.pressEscape();
      else await step(setup, () => app.actions.popScreen());
    }
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(activeLayers(keymap)).toEqual(layers);
    expect(activeLayers(keymap)).toHaveLength(2);
    expect(keymap.getCommandEntries({ visibility: "registered" })).toHaveLength(registered);
  });
});
