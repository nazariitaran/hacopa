import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { ask, choose, confirm } from "../../../src/tui/shell/dialogs.tsx";
import { useScreen } from "../../../src/tui/shell/screen-place.tsx";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { mountApp } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { columnOf, focusedButton, lineWith, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();

const ITEMS = ["ticket 1", "ticket 2", "ticket 3", "ticket 4"];
const cursors: RowKey[] = [];

/** A page whose list has focus while the page is on top. */
function ListPage() {
  const { isTop, active } = useScreen();
  const [cursor, setCursor] = useState<RowKey | undefined>(undefined);
  return (
    <List
      items={ITEMS}
      itemKey={(item) => item}
      cursor={cursor}
      onCursorChange={(key) => {
        cursors.push(key);
        setCursor(key);
      }}
      focused={isTop}
      active={active}
    />
  );
}

const SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { title: "Tickets", layer: "page:list", tab: true, Component: ListPage },
};

/** Opens a dialog inside act(), and gives back its answer. */
async function opened<T>(setup: Mounted, open: () => Promise<T>): Promise<{ answer: Promise<T> }> {
  let answer: Promise<T> | undefined;
  await step(setup, () => {
    answer = open();
  });
  if (answer === undefined) throw new Error("no dialog opened");
  return { answer };
}

async function mountPage() {
  cursors.length = 0;
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    screens: SCREENS,
    renderer: { clock, width: 70, height: 20 },
  });
  const { setup, app } = harness;
  await step(setup, () => app.actions.showPage("tickets"));
  await step(setup);
  const list = setup.renderer.currentFocusedRenderable;
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { ...harness, list, pressEscape };
}

describe("a dialog over a page", () => {
  test("draws over the page, which shows around it and takes no keys", async () => {
    const { setup, app, list } = await mountPage();
    expect(list).not.toBeNull();
    await opened(setup, () =>
      confirm(app, { title: "Delete ticket 3?", body: "Two tickets depend on it." }),
    );
    let frame = await step(setup);
    frame = await step(setup);
    expect(frame).toContain("ticket 1");
    expect(lineWith(frame, "Delete ticket 3?")).toContain("┌─Delete ticket 3?─");
    expect(lineWith(frame, "OK ]")).toContain("[ OK ] [ Cancel ]");
    expect(setup.renderer.currentFocusedRenderable).not.toBe(list);
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(cursors).toEqual([]);
  });

  test("enter runs the focused button, and focus returns to where it was", async () => {
    const { setup, app, list } = await mountPage();
    const { answer } = await opened(setup, () => confirm(app, { title: "Delete ticket 3?" }));
    await step(setup);
    expect(focusedButton(setup)).toBe("[ OK ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toBe(true);
    const frame = await step(setup);
    expect(frame).not.toContain("Delete ticket 3?");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
    expect(setup.renderer.currentFocusedRenderable).toBe(list);
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(cursors).toEqual(["ticket 2"]);
  });

  test("the cancel button answers false", async () => {
    const { setup, app } = await mountPage();
    const { answer } = await opened(setup, () =>
      confirm(app, { title: "Delete ticket 3?", confirmLabel: "Delete" }),
    );
    await step(setup);
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toBe(false);
  });

  test("escape cancels, and focus returns to where it was", async () => {
    const { setup, app, list, pressEscape } = await mountPage();
    const { answer } = await opened(setup, () => confirm(app, { title: "Delete ticket 3?" }));
    await step(setup);
    await pressEscape();
    expect(await answer).toBe(false);
    expect(app.getState().screens).toHaveLength(1);
    expect(setup.renderer.currentFocusedRenderable).toBe(list);
  });

  test("a click on a button runs it", async () => {
    const { setup, app } = await mountPage();
    const { answer } = await opened(setup, () => confirm(app, { title: "Delete ticket 3?" }));
    const frame = await step(setup);
    const line = lineWith(frame, "Cancel ]");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(line, "Cancel"), rowOf(frame, "Cancel")),
    );
    expect(await answer).toBe(false);
  });

  test("a dialog that leaves the stack another way answers as cancelled", async () => {
    const { setup, app } = await mountPage();
    const { answer: confirmed } = await opened(setup, () =>
      confirm(app, { title: "Delete ticket 3?" }),
    );
    const { answer: chosen } = await opened(setup, () =>
      choose(app, {
        title: "Move to",
        options: [{ value: "a", label: "A" }],
        initial: "a",
      }),
    );
    await step(setup);
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual([
      "tickets",
      "dialog",
      "dialog",
    ]);
    await step(setup, () => app.actions.showPage("tickets"));
    expect(await confirmed).toBe(false);
    expect(await chosen).toBeUndefined();
  });

  test("a choice dialog opens on the given option and answers with the one chosen", async () => {
    const { setup, app } = await mountPage();
    const { answer } = await opened(setup, () =>
      choose(app, {
        title: "Move its tickets to",
        options: ["Backlog", "To do", "Doing"].map((label) => ({ value: label, label })),
        initial: "Backlog",
      }),
    );
    const frame = await step(setup);
    expect(lineWith(frame, "Backlog")).toContain("› Backlog");
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toBe("To do");
    expect(cursors).toEqual([]);
  });

  test("a dialog with three buttons answers with the key of the one pressed", async () => {
    const { setup, app, pressEscape } = await mountPage();
    const buttons = [
      { key: "overwrite", label: "Overwrite" },
      { key: "reload", label: "Reload" },
      { key: "keep", label: "Keep editing" },
    ];
    const { answer: first } = await opened(setup, () =>
      ask(app, { title: "The ticket changed", buttons, initialButton: "keep" }),
    );
    await step(setup);
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await first).toBe("reload");
    const { answer: second } = await opened(setup, () =>
      ask(app, { title: "The ticket changed", buttons }),
    );
    await step(setup);
    await pressEscape();
    expect(await second).toBeUndefined();
  });

  test("a dialog over a dialog: each answers on its own, and focus goes back down the stack", async () => {
    const { setup, app, list } = await mountPage();
    const { answer: lower } = await opened(setup, () => confirm(app, { title: "Lower" }));
    await step(setup);
    await step(setup, () => setup.mockInput.pressTab());
    const { answer: upper } = await opened(setup, () => confirm(app, { title: "Upper" }));
    await step(setup);
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await upper).toBe(true);
    await step(setup);
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await lower).toBe(false);
    await step(setup);
    expect(setup.renderer.currentFocusedRenderable).toBe(list);
  });
});
