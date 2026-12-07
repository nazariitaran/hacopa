import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { createLogger } from "../../../src/log/logger.ts";
import { captureConsole } from "../../../src/tui/console.ts";
import { ErrorBoundary } from "../../../src/tui/error-boundary.tsx";
import {
  ChoiceDialog,
  ConfirmDialog,
  Dialog,
  FormDialog,
  type FormDialogProps,
} from "../../../src/tui/widgets/dialog.tsx";
import type { FormField, FormValues } from "../../../src/tui/widgets/form.tsx";
import { TextField } from "../../../src/tui/widgets/text-field.tsx";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import {
  CURSOR,
  columnOf,
  focusedButton,
  hintsOf,
  inKit,
  lines,
  lineWith,
  rowOf,
} from "./helpers.tsx";

const mount = mountPerTest();

const BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
];

async function mountDialog(initialButton?: string) {
  const seen: string[] = [];
  const clock = new ManualClock();
  const setup = await mount(
    inKit(
      <Dialog
        title="The ticket changed"
        body="Someone else saved it after you opened it."
        buttons={BUTTONS}
        {...(initialButton === undefined ? {} : { initialButton })}
        onButton={(key) => seen.push(key)}
        onCancel={() => seen.push("cancelled")}
      />,
    ),
    { clock, width: 60, height: 14 },
  );
  await step(setup);
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { setup, seen, pressEscape };
}

describe("a confirm dialog", () => {
  async function mountConfirm() {
    const answers: boolean[] = [];
    const setup = await mount(
      inKit(
        <ConfirmDialog
          title="Delete it?"
          confirmLabel="Delete"
          onAnswer={(a) => answers.push(a)}
        />,
      ),
      { width: 60, height: 14 },
    );
    await step(setup);
    return { setup, answers };
  }

  test("opens on its cancel button, so enter keeps things as they are", async () => {
    const { setup, answers } = await mountConfirm();
    expect(lineWith(setup.captureCharFrame(), "Delete ]")).toContain("[ Delete ] [ Cancel ]");
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual([false]);
  });

  test("shift+tab and the left arrow move to the confirm button, which enter presses", async () => {
    const { setup, answers } = await mountConfirm();
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    expect(focusedButton(setup)).toBe("[ Delete ]");
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual([true]);
  });
});

describe("a dialog", () => {
  test("draws a title, a body and its buttons in a box, centred", async () => {
    const { setup } = await mountDialog();
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "The ticket changed")).toBe(
      "     ┌─The ticket changed─────────────────────────────┐",
    );
    expect(lineWith(frame, "Someone")).toContain("│ Someone else saved it after you opened it.");
    expect(lineWith(frame, "Overwrite")).toContain("[ Overwrite ] [ Reload ] [ Keep editing ] │");
  });

  test("focuses the first button, or the one given", async () => {
    expect(focusedButton((await mountDialog()).setup)).toBe("[ Overwrite ]");
    expect(focusedButton((await mountDialog("keep")).setup)).toBe("[ Keep editing ]");
  });

  test("tab and right move to the next button, shift+tab and left back, wrapping", async () => {
    const { setup } = await mountDialog();
    const seen: string[] = [];
    const press = async (run: () => void) => {
      await step(setup, run);
      seen.push(focusedButton(setup));
    };
    await press(() => setup.mockInput.pressTab());
    await press(() => setup.mockInput.pressArrow("right"));
    await press(() => setup.mockInput.pressTab());
    await press(() => setup.mockInput.pressTab({ shift: true }));
    await press(() => setup.mockInput.pressArrow("left"));
    expect(seen).toEqual([
      "[ Reload ]",
      "[ Keep editing ]",
      "[ Overwrite ]",
      "[ Keep editing ]",
      "[ Reload ]",
    ]);
  });

  test("enter runs the focused button, and so does space", async () => {
    const { setup, seen } = await mountDialog();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressKey(" "));
    expect(seen).toEqual(["reload", "keep"]);
  });

  test("escape cancels", async () => {
    const { seen, pressEscape } = await mountDialog();
    await pressEscape();
    expect(seen).toEqual(["cancelled"]);
  });

  test("a click on a button runs it", async () => {
    const { setup, seen } = await mountDialog();
    const frame = setup.captureCharFrame();
    const line = lineWith(frame, "Reload");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(line, "Reload"), rowOf(frame, "Reload")),
    );
    expect(seen).toEqual(["reload"]);
    expect(focusedButton(setup)).toBe("[ Reload ]");
  });
});

const STATUSES = ["Backlog", "To do", "Doing", "Done"].map((label) => ({ value: label, label }));

async function mountChoice() {
  const answers: (string | undefined)[] = [];
  const clock = new ManualClock();
  const setup = await mount(
    inKit(
      <ChoiceDialog
        title="Move the tickets to"
        options={STATUSES}
        initial="Backlog"
        confirmLabel="Move"
        onAnswer={(value) => answers.push(value)}
      />,
    ),
    { clock, width: 60, height: 16 },
  );
  await step(setup);
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { setup, answers, pressEscape };
}

describe("a choice dialog", () => {
  test("opens with the given option under the cursor, the list focused", async () => {
    const { setup } = await mountChoice();
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "Backlog")).toContain(`│ ${CURSOR} Backlog`);
    expect(lineWith(frame, "Move ]")).toContain("[ Move ] [ Cancel ] │");
  });

  test("enter in the list answers with the option under the cursor", async () => {
    const { setup, answers } = await mountChoice();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual(["Doing"]);
  });

  test("the confirm button answers with the option under the cursor; cancel with nothing", async () => {
    const { setup, answers } = await mountChoice();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Move ]");
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual(["To do", undefined]);
  });

  test("down past the last option moves to the buttons, and up from them back to the list", async () => {
    const { setup, answers } = await mountChoice();
    for (let at = 0; at < 4; at++) await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ Move ]");
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressArrow("up"));
    await step(setup, () => setup.mockInput.pressArrow("up"));
    await step(setup, () => setup.mockInput.pressArrow("up"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual(["Doing"]);
  });

  test("escape answers with nothing", async () => {
    const { answers, pressEscape } = await mountChoice();
    await pressEscape();
    expect(answers).toEqual([undefined]);
  });

  test("a click on an option moves the cursor there and focuses the list", async () => {
    const { setup, answers } = await mountChoice();
    await step(setup, () => setup.mockInput.pressTab());
    const frame = setup.captureCharFrame();
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "Done"), "Done"), rowOf(frame, "Done")),
    );
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual(["Done"]);
  });
});

describe("a dialog's keys", () => {
  test("the footer shows the focused button's keys over the dialog's", async () => {
    const { setup, keymap } = await mountApp(mount, {
      renderer: { width: 140, height: 16 },
      children: (
        <box height={8}>
          <Dialog title="Sure?" buttons={BUTTONS} onButton={() => {}} onCancel={() => {}} />
        </box>
      ),
    });
    await step(setup);
    expect(hintsOf(keymap).slice(0, 4)).toEqual([
      "enter Press button",
      "esc Cancel",
      "tab Next",
      "⇧tab Previous",
    ]);
  });

  test("enter on a button never accepts the content, though the button's key is rebound", async () => {
    const answers: (string | undefined)[] = [];
    const { setup } = await mountApp(mount, {
      settings: { keyBindings: { "button.press": ["x"] } },
      renderer: { width: 60, height: 16 },
      children: (
        <box height={12}>
          <ChoiceDialog
            title="Move to"
            options={STATUSES}
            initial="Backlog"
            onAnswer={(value) => answers.push(value)}
          />
        </box>
      ),
    });
    await step(setup);
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(answers).toEqual([]);
    await step(setup, () => setup.mockInput.pressKey("x"));
    expect(answers).toEqual([undefined]);
  });

  test("left and right stay with a text field that has focus in a dialog; tab still moves", async () => {
    let typed = "";
    const { setup } = await mountApp(mount, {
      renderer: { width: 60, height: 16 },
      children: (
        <box height={10}>
          <Dialog
            title="Rename"
            buttons={[{ key: "ok", label: "OK" }]}
            onButton={() => {}}
            onCancel={() => {}}
            content={(focus) => (
              <TextField
                {...focus}
                value={typed}
                onChange={(value) => {
                  typed = value;
                }}
              />
            )}
          />
        </box>
      ),
    });
    await step(setup);
    await step(setup, () => setup.mockInput.typeText("ac"));
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.typeText("b"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    expect(typed).toBe("abc");
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ OK ]");
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ OK ]");
  });
});

describe("a dialog without focus", () => {
  test("focuses no button; a click on one asks for focus and presses it", async () => {
    const seen: string[] = [];
    const setup = await mount(
      inKit(
        <Dialog
          title="Sure?"
          buttons={BUTTONS}
          focused={false}
          onButton={(key) => seen.push(key)}
          onCancel={() => seen.push("cancelled")}
          onFocusRequest={() => seen.push("focus")}
        />,
      ),
      { width: 60, height: 14 },
    );
    const frame = await step(setup);
    expect(setup.renderer.currentFocusedRenderable).toBeNull();
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen).toEqual([]);
    const line = lineWith(frame, "Reload");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(line, "Reload"), rowOf(frame, "Reload")),
    );
    expect(seen).toEqual(["focus", "reload"]);
  });
});

describe("a form dialog", () => {
  const FIELDS: FormField[] = [
    { kind: "text", key: "name", label: "Name" },
    { kind: "text", key: "colour", label: "Colour" },
  ];

  async function mountForm(props: Partial<FormDialogProps> = {}) {
    const submitted: FormValues[] = [];
    const cancelled: true[] = [];
    const clock = new ManualClock();
    const setup = await mount(
      inKit(
        <FormDialog
          title="New tag"
          fields={FIELDS}
          values={{ name: "ui", colour: "" }}
          onSubmit={(values) => submitted.push(values)}
          onCancel={() => cancelled.push(true)}
          {...props}
        />,
      ),
      { clock, width: 60, height: 16 },
    );
    await step(setup);
    return { setup, submitted, cancelled, clock };
  }

  test("draws the title, the body, the fields with their values and OK and Cancel", async () => {
    const { setup } = await mountForm({ body: "A tag groups tickets." });
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "New tag")).toContain("┌─New tag─");
    expect(lineWith(frame, "A tag groups")).toContain("│ A tag groups tickets.");
    expect(rowOf(frame, "A tag groups")).toBeLessThan(rowOf(frame, "Name"));
    expect(lines(frame)[rowOf(frame, "Name") + 1]).toContain("│ ┃ui");
    expect(lineWith(frame, "Colour")).toContain("│ Colour");
    expect(lineWith(frame, "OK ]")).toContain("[ OK ] [ Cancel ]");
  });

  test("sets its buttons at the right, a blank line below the last field", async () => {
    const { setup } = await mountForm();
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "OK ]")).toContain("[ OK ] [ Cancel ] │");
    expect(lines(frame)[rowOf(frame, "OK ]") - 1]).toMatch(/│\s+│/);
    expect(rowOf(frame, "OK ]")).toBe(rowOf(frame, "Colour") + 3);
  });

  test("takes the labels it is given", async () => {
    const { setup } = await mountForm({ submitLabel: "Add", cancelLabel: "Back" });
    expect(lineWith(setup.captureCharFrame(), "Add ]")).toContain("[ Add ] [ Back ]");
  });

  test("mod+s submits the edited values from any field", async () => {
    const { setup, submitted } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.typeText("red"));
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(submitted).toEqual([{ name: "ui", colour: "red" }]);
  });

  test("down and up walk the fields and the buttons; left and right move between the buttons", async () => {
    const { setup, submitted } = await mountForm();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.typeText("red"));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ OK ]");
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(submitted).toEqual([{ name: "ui", colour: "red" }]);
  });

  test("escape and the cancel button cancel", async () => {
    const { setup, cancelled, clock } = await mountForm();
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));
    for (let at = 0; at < 3; at++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(cancelled).toEqual([true, true]);
  });

  test("shows a message under its field", async () => {
    const { setup } = await mountForm({ messages: { colour: "no such colour" } });
    const frame = await step(setup);
    expect(rowOf(frame, "no such colour")).toBe(rowOf(frame, "Colour") + 2);
  });
});

describe("a dialog with no buttons", () => {
  test("is refused when it is drawn", async () => {
    const restore = captureConsole(createLogger({ folder: freshHome(), front: "tui" }));
    const errors: unknown[] = [];
    try {
      await mount(
        inKit(
          <ErrorBoundary onError={(error) => errors.push(error)}>
            <Dialog title="Empty" buttons={[]} onButton={() => {}} onCancel={() => {}} />
          </ErrorBoundary>,
        ),
      );
    } finally {
      restore();
    }
    expect(String(errors[0])).toContain("a dialog needs a button");
  });
});
