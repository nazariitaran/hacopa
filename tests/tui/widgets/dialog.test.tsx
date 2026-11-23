import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { ChoiceDialog, Dialog } from "../../../src/tui/widgets/dialog.tsx";
import { mountPerTest, step } from "../render.ts";
import { columnOf, focusedButton, inKit, lineWith, rowOf } from "./helpers.tsx";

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
    expect(lineWith(frame, "Backlog")).toContain("│ › Backlog");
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
