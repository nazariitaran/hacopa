import { beforeEach, describe, expect, test } from "bun:test";
import type { ScrollBoxRenderable } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { AppKeymap } from "../../../src/tui/commands/keymap.ts";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { screenKinds } from "../state/helpers.ts";
import {
  DRAFT_THEN_PAGE,
  LIST_THEN_DIALOG,
  LIST_THEN_OWN_ESCAPE,
  LIST_THEN_PAGE,
  ran,
  SCREEN_COMMANDS,
  TALL_THEN_DIALOG,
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

/** Every binding of every active key, counted without folding repeats, `useBindings` keys included. */
function activeBindings(keymap: AppKeymap): number {
  return keymap
    .getActiveKeys({ includeBindings: true })
    .reduce((sum, key) => sum + (key.bindings?.length ?? 1), 0);
}

function registeredBindings(keymap: AppKeymap): number {
  return keymap
    .getCommandEntries({ visibility: "registered" })
    .reduce((sum, entry) => sum + Math.max(entry.bindings.length, 1), 0);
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
    expect(screenKinds({ app })).toEqual(["tickets"]);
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
    expect(screenKinds({ app })).toEqual(["tickets"]);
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
    expect(activeLayers(keymap)).toEqual(["global", "overlay:dialog", "stack"]);
  });

  test("Back ranks below the top page and above global: the footer lists it between them", async () => {
    const harness = await mountStack(LIST_THEN_PAGE);
    const { setup, app } = harness;
    const frame = await step(setup, () => {
      app.actions.pushScreen("docs");
      app.actions.pushScreen("tickets");
    });
    const footer = footerOf(frame);
    expect(footer).toStartWith("esc Back  m Mark  ");
    expect(footer.indexOf("q Quit")).toBeGreaterThan(footer.indexOf("m Mark"));
  });

  test("a page that binds escape itself takes it from Back", async () => {
    const harness = await mountStack(LIST_THEN_OWN_ESCAPE);
    const { setup, app } = harness;
    await step(setup, () => {
      app.actions.pushScreen("tickets");
      app.actions.pushScreen("docs");
    });
    await harness.pressEscape();
    expect(ran).toEqual(["own-escape"]);
    expect(app.getState().screens).toHaveLength(2);
  });

  test("Back run on the last screen, as the palette would run it, leaves the screen", async () => {
    const harness = await mountStack(LIST_THEN_PAGE);
    const { setup, app } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    const back = APP_COMMANDS.find((spec) => spec.id === "screen.back");
    await step(setup, () =>
      back?.run({
        renderer: setup.renderer,
        app: () => app,
        quit: () => {},
        clipboard: harness.clipboard.appClipboard,
        keymap: harness.keymap,
        registry: harness.registry,
      }),
    );
    expect(screenKinds({ app })).toEqual(["tickets"]);
  });

  test("after 20 pushes and pops, every active and registered binding is as at the start, and each key runs once", async () => {
    const harness = await mountStack(LIST_THEN_DIALOG);
    const { setup, app, keymap } = harness;
    await step(setup, () => app.actions.pushScreen("tickets"));
    const before = { active: activeBindings(keymap), registered: registeredBindings(keymap) };
    for (let i = 0; i < 20; i++) {
      await step(setup, () => app.actions.pushScreen(i % 2 === 0 ? "docs" : "tickets"));
      if (i % 3 === 0) await harness.pressEscape();
      else await step(setup, () => app.actions.popScreen());
    }
    expect(screenKinds({ app })).toEqual(["tickets"]);
    expect(activeBindings(keymap)).toBe(before.active);
    expect(registeredBindings(keymap)).toBe(before.registered);
    expect(activeLayers(keymap)).toEqual(["global", "page:list"]);

    await harness.press("m");
    expect(ran).toEqual(["mark"]);
    const frame = await harness.press("j");
    expect(frame).toContain("> row 2");
    expect(frame).toContain("  row 3");
  });
});

describe("the page area", () => {
  test("clips a page and an overlay too big for it, so the rule, the notice line and the footer stay", async () => {
    const harness = await mountApp(mount, {
      commands: SCREEN_COMMANDS,
      screens: TALL_THEN_DIALOG,
      renderer: { width: 40, height: 10 },
    });
    const { setup, app } = harness;
    await step(setup, () => {
      app.actions.pushScreen("tickets");
      app.actions.pushScreen("docs");
      app.actions.pushScreen("docs");
      app.actions.showNotice("a notice");
    });
    const lines = (await step(setup)).split("\n");
    expect(lines[1]).toMatch(/^─+$/);
    expect(lines[2]).toContain("tall row 1");
    expect(lines[7]).toContain("tall row 6");
    expect(lines.join("\n")).not.toContain("tall row 7");
    expect(lines[8]).toMatch(/^ a notice +$/);
    expect(lines[9]).toMatch(/^ esc Back {2}o Ok .* $/);
    expect(lines.slice(2, 10).every((line) => line.startsWith(" ") && line.endsWith(" "))).toBe(
      true,
    );
  });
});
