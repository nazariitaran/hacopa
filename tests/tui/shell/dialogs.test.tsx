import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { HacopaError } from "../../../src/core/errors.ts";
import { createLogger } from "../../../src/log/logger.ts";
import {
  ask,
  askForm,
  askWith,
  choose,
  confirm,
  type DialogPlace,
} from "../../../src/tui/shell/dialogs.tsx";
import { useScreen } from "../../../src/tui/shell/screen-place.tsx";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { type AppStore, createAppStore } from "../../../src/tui/state/app-state.ts";
import { Button } from "../../../src/tui/widgets/button.tsx";
import type { FormField, FormValues } from "../../../src/tui/widgets/form.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { columnOf, focusedButton, lineWith, rowOf } from "../widgets/helpers.tsx";
import { Dialog as SmallOverlay } from "./screens.tsx";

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

/** `docs` is a small overlay that leaves the dialog under it in view. */
const WITH_SMALL_OVERLAY: ScreenSet = {
  ...SCREENS,
  docs: { title: "Small", layer: "overlay:small", Component: SmallOverlay },
};

/** The app state, with a count of the listeners it has. */
function countedApp() {
  const store = createAppStore({
    log: createLogger({ folder: freshHome(), front: "tui" }),
    env: { HACOPA_HOME: freshHome() },
  });
  const counted = { listeners: 0 };
  const app: AppStore = {
    ...store,
    subscribe(listener) {
      counted.listeners++;
      const off = store.subscribe(listener);
      return () => {
        counted.listeners--;
        off();
      };
    },
  };
  return { app, counted };
}

async function mountPage(screens: ScreenSet = SCREENS, given?: AppStore) {
  cursors.length = 0;
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    screens,
    renderer: { clock, width: 70, height: 20 },
    ...(given === undefined ? {} : { app: given }),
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

  test("a click on a dialog that another screen covers is no answer", async () => {
    const { setup, app } = await mountPage(WITH_SMALL_OVERLAY);
    const { answer } = await opened(setup, () => confirm(app, { title: "Under" }));
    let settled = false;
    void answer.then(() => {
      settled = true;
    });
    await step(setup, () => app.actions.pushScreen("docs"));
    const frame = await step(setup);
    expect(frame).toContain("dialog");
    const line = lineWith(frame, "OK ]");
    await step(setup, () => setup.mockMouse.click(columnOf(line, "OK"), rowOf(frame, "OK ]")));
    await step(setup);
    expect(settled).toBe(false);
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual([
      "tickets",
      "dialog",
      "docs",
    ]);
  });

  test("once no dialog is open, the host no longer listens to the app state", async () => {
    const { app: counted, counted: count } = countedApp();
    const { setup, app } = await mountPage(SCREENS, counted);
    const before = count.listeners;
    const { answer } = await opened(setup, () => confirm(app, { title: "Delete?" }));
    expect(count.listeners).toBeGreaterThan(before);
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toBe(true);
    await step(setup);
    expect(count.listeners).toBe(before);
  });
});

describe("a dialog that draws itself", () => {
  /** Opens one whose `Pick` button answers "picked"; `places` gets what each draw was given. */
  async function openDrawn(setup: Mounted, app: AppStore) {
    const places: DialogPlace<string>[] = [];
    const opening = await opened(setup, () =>
      askWith<string>(app, (place) => {
        places.push(place);
        return (
          <Button
            label="Pick"
            onPress={() => place.answer("picked")}
            focused={place.focused}
            active={place.active}
          />
        );
      }),
    );
    await step(setup);
    let settled = false;
    void opening.answer.then(() => {
      settled = true;
    });
    return { ...opening, places, settled: () => settled };
  }

  test("answers with what it gives, focused while on top, and leaves the stack", async () => {
    const { setup, app } = await mountPage();
    const { answer, places } = await openDrawn(setup, app);
    expect(focusedButton(setup)).toBe("[ Pick ]");
    expect(places.at(-1)?.focused).toBe(true);
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toBe("picked");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("a cancel answers undefined", async () => {
    const { setup, app } = await mountPage();
    const { answer, places } = await openDrawn(setup, app);
    await step(setup, () => places.at(-1)?.answer(undefined));
    expect(await answer).toBeUndefined();
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("dropped by showPage(), it answers undefined", async () => {
    const { setup, app } = await mountPage();
    const { answer } = await openDrawn(setup, app);
    await step(setup, () => app.actions.showPage("tickets"));
    expect(await answer).toBeUndefined();
  });

  test("an answer while another screen covers it is ignored", async () => {
    const { setup, app } = await mountPage(WITH_SMALL_OVERLAY);
    const { places, settled } = await openDrawn(setup, app);
    await step(setup, () => app.actions.pushScreen("docs"));
    await step(setup, () => places.at(-1)?.answer("late"));
    await step(setup);
    expect(settled()).toBe(false);
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual([
      "tickets",
      "dialog",
      "docs",
    ]);
  });
});

describe("a form dialog", () => {
  const FIELDS: FormField[] = [
    { kind: "text", key: "name", label: "Name" },
    { kind: "checkbox", key: "urgent", label: "Urgent" },
  ];

  test("stays open while submit refuses, with the message under its field, and answers the accepted values", async () => {
    const { setup, app, list } = await mountPage();
    const submitted: FormValues[] = [];
    const { answer } = await opened(setup, () =>
      askForm(app, {
        title: "New tag",
        fields: FIELDS,
        values: { name: "", urgent: false },
        submitLabel: "Add",
        submit: async (values) => {
          submitted.push(values);
          return values.name === "taken" ? { name: "that name is taken" } : undefined;
        },
      }),
    );
    await step(setup, () => setup.mockInput.typeText("taken"));
    await step(setup, () => setup.mockInput.pressEnter());
    let frame = await step(setup);
    expect(rowOf(frame, "that name is taken")).toBe(rowOf(frame, "Name") + 2);
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets", "dialog"]);

    await step(setup, () => setup.mockInput.pressKey("2"));
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressKey(" "));
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Add ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toEqual({ name: "taken2", urgent: true });
    expect(submitted).toEqual([
      { name: "taken", urgent: false },
      { name: "taken2", urgent: true },
    ]);
    frame = await step(setup);
    expect(frame).not.toContain("New tag");
    expect(setup.renderer.currentFocusedRenderable).toBe(list);
  });

  test("a submit can reload the form on other values, which drops what was typed and the messages", async () => {
    const { setup, app } = await mountPage();
    const { answer } = await opened(setup, () =>
      askForm(app, {
        title: "Edit tag",
        fields: FIELDS,
        values: { name: "ui", urgent: false },
        submit: async (values, form) => {
          if (values.name === "taken") return { name: "that name is taken" };
          if (values.name === "uix") {
            form.reload({ name: "fresh", urgent: true });
            return {};
          }
          return undefined;
        },
      }),
    );
    await step(setup, () => setup.mockInput.typeText("x"));
    await step(setup, () => setup.mockInput.pressEnter());
    let frame = await step(setup);
    expect(lineWith(frame, "fresh")).toBeDefined();
    expect(frame).not.toContain("uix");
    expect(lineWith(frame, "Urgent")).toContain("▣");

    for (let n = 0; n < "fresh".length; n++)
      await step(setup, () => setup.mockInput.pressBackspace());
    await step(setup, () => setup.mockInput.typeText("taken"));
    await step(setup, () => setup.mockInput.pressEnter());
    frame = await step(setup);
    expect(frame).toContain("that name is taken");
    for (let n = 0; n < "taken".length; n++)
      await step(setup, () => setup.mockInput.pressBackspace());
    await step(setup, () => setup.mockInput.typeText("uix"));
    await step(setup, () => setup.mockInput.pressEnter());
    frame = await step(setup);
    expect(frame).not.toContain("that name is taken");
    expect(lineWith(frame, "fresh")).toBeDefined();

    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toEqual({ name: "fresh", urgent: true });
  });

  test("a submit clears the messages of the one before while it runs", async () => {
    const { setup, app } = await mountPage();
    let settle: (refused: Record<string, string> | undefined) => void = () => {};
    let calls = 0;
    const { answer } = await opened(setup, () =>
      askForm(app, {
        title: "New tag",
        fields: FIELDS,
        values: { name: "" },
        submit: () => {
          calls++;
          if (calls === 1) return Promise.resolve({ name: "that name is taken" });
          return new Promise((resolve) => (settle = resolve));
        },
      }),
    );
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await step(setup)).toContain("that name is taken");
    await step(setup, () => setup.mockInput.typeText("ui"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await step(setup)).not.toContain("that name is taken");
    await step(setup, () => settle(undefined));
    expect(await answer).toEqual({ name: "ui" });
  });

  test("escape and the cancel button answer undefined, and submit is not called", async () => {
    const { setup, app, pressEscape } = await mountPage();
    let calls = 0;
    const spec = {
      title: "New tag",
      fields: FIELDS,
      values: { name: "" },
      submit: async () => {
        calls++;
        return undefined;
      },
    };
    const { answer: escaped } = await opened(setup, () => askForm(app, spec));
    await step(setup, () => setup.mockInput.typeText("x"));
    await pressEscape();
    expect(await escaped).toBeUndefined();

    const { answer: cancelled } = await opened(setup, () => askForm(app, spec));
    for (let at = 0; at < 3; at++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(await cancelled).toBeUndefined();
    expect(calls).toBe(0);
    expect(app.getState().screens).toHaveLength(1);
  });

  test("leaving the stack another way answers as cancelled", async () => {
    const { setup, app } = await mountPage();
    const { answer } = await opened(setup, () =>
      askForm(app, { title: "New tag", fields: FIELDS, values: {}, submit: async () => undefined }),
    );
    await step(setup, () => app.actions.showPage("tickets"));
    expect(await answer).toBeUndefined();
  });

  test("escape and the cancel button do nothing while a submit runs", async () => {
    const { setup, app, pressEscape } = await mountPage();
    let settle: (refused: Record<string, string> | undefined) => void = () => {};
    const { answer } = await opened(setup, () =>
      askForm(app, {
        title: "New tag",
        fields: FIELDS,
        values: { name: "" },
        submit: () => new Promise((resolve) => (settle = resolve)),
      }),
    );
    await step(setup, () => setup.mockInput.typeText("ui"));
    await step(setup, () => setup.mockInput.pressEnter());
    await pressEscape();
    for (let at = 0; at < 3; at++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets", "dialog"]);

    await step(setup, () => settle(undefined));
    expect(await answer).toEqual({ name: "ui" });
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
  });

  test("a submit that fails shows its error as the notice, and the dialog stays usable", async () => {
    const { setup, app } = await mountPage();
    let calls = 0;
    const { answer } = await opened(setup, () =>
      askForm(app, {
        title: "New tag",
        fields: FIELDS,
        values: { name: "" },
        submit: async () => {
          calls++;
          if (calls === 1) throw new HacopaError("conflict", "the tags changed meanwhile");
          return undefined;
        },
      }),
    );
    await step(setup, () => setup.mockInput.typeText("ui"));
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup);
    expect(app.getState().notice).toBe("the tags changed meanwhile");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets", "dialog"]);

    await step(setup, () => setup.mockInput.pressEnter());
    expect(await answer).toEqual({ name: "ui" });
    expect(calls).toBe(2);
  });
});
