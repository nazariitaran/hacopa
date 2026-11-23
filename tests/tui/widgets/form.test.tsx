import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import {
  Form,
  type FormField,
  type FormValue,
  type FormValues,
  formChanged,
} from "../../../src/tui/widgets/form.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const FIELDS: readonly FormField[] = [
  { kind: "text", key: "title", label: "Title" },
  { kind: "textarea", key: "notes", label: "Notes", height: 2 },
  {
    kind: "select",
    key: "status",
    label: "Status",
    options: [
      { value: "todo", label: "To do" },
      { value: "doing", label: "Doing" },
      { value: "done", label: "Done" },
    ],
  },
  { kind: "checkbox", key: "urgent", label: "Urgent" },
];

const OPENED: FormValues = { title: "Fix bug", notes: "Some notes", status: "todo", urgent: false };

interface Seen {
  submits: { values: FormValues; changed: boolean }[];
  cancels: boolean[];
}

let setMessages: (messages: Record<string, string>) => void = () => {};

function FormUnderTest(props: { seen: Seen; buttons?: boolean }) {
  const { seen } = props;
  const [values, setValues] = useState(OPENED);
  const [messages, setShown] = useState<Record<string, string>>({});
  setMessages = setShown;
  return (
    <box flexDirection="column" width={30}>
      <Form
        fields={FIELDS}
        values={values}
        onChange={(key: string, value: FormValue) => setValues((was) => ({ ...was, [key]: value }))}
        messages={messages}
        onSubmit={(submitted, changed) => seen.submits.push({ values: submitted, changed })}
        onCancel={(changed) => seen.cancels.push(changed)}
        {...(props.buttons === true ? { submitLabel: "Save", cancelLabel: "Cancel" } : {})}
      />
    </box>
  );
}

async function mountForm(buttons = false) {
  const seen: Seen = { submits: [], cancels: [] };
  const clock = new ManualClock();
  const setup = await mount(inKit(<FormUnderTest seen={seen} buttons={buttons} />), {
    clock,
    height: 16,
  });
  await step(setup);
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { setup, seen, pressEscape };
}

/** The frame line where the focused renderable starts. */
function focusedLine(setup: Mounted): string {
  const focused = setup.renderer.currentFocusedRenderable;
  if (focused === null) return "nothing";
  return lines(setup.captureCharFrame())[focused.y]?.trim() ?? "";
}

describe("a form", () => {
  test("draws each field under its label", async () => {
    const { setup } = await mountForm();
    expect(lines(setup.captureCharFrame()).slice(0, 8)).toEqual([
      "Title",
      "Fix bug",
      "Notes",
      "Some notes",
      "",
      "Status",
      "To do                        ▾",
      "□ Urgent",
    ]);
  });

  test("tab walks the fields in order and wraps; shift+tab walks back", async () => {
    const { setup } = await mountForm();
    const seen = [focusedLine(setup)];
    for (let i = 0; i < 4; i++) {
      await step(setup, () => setup.mockInput.pressTab());
      seen.push(focusedLine(setup));
    }
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    seen.push(focusedLine(setup));
    expect(seen).toEqual([
      "Fix bug",
      "Some notes",
      "To do                        ▾",
      "□ Urgent",
      "Fix bug",
      "□ Urgent",
    ]);
  });

  test("tab leaves a text area and types no tab into it", async () => {
    const { setup, seen } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toStartWith("To do");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(seen.submits[0]?.values.notes).toBe("Some notes");
  });

  test("a click focuses the field under it, and typing goes there", async () => {
    const { setup, seen } = await mountForm();
    let frame = setup.captureCharFrame();
    // A click on a select opens its list, which takes focus.
    await step(setup, () => setup.mockMouse.click(3, rowOf(frame, "To do")));
    expect(focusedLine(setup)).toBe("› To do");
    frame = await step(setup);
    await step(setup, () => setup.mockMouse.click(12, rowOf(frame, "Some notes")));
    expect(focusedLine(setup)).toBe("Some notes");
    await step(setup, () => setup.mockInput.typeText("!"));
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(String(seen.submits[0]?.values.notes)).toContain("!");
  });

  test("a message shows under its field, takes focus there, and goes when the field changes", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    let frame = await step(setup, () => setMessages({ status: "Pick a status" }));
    expect(rowOf(frame, "Pick a status")).toBe(rowOf(frame, "To do") + 1);
    expect(focusedLine(setup)).toStartWith("To do");
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(frame).toContain("Doing");
    expect(frame).not.toContain("Pick a status");
    expect(rowOf(frame, "Urgent")).toBe(rowOf(frame, "Doing") + 1);
  });

  test("a message that is still given shows again after the next submit", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setMessages({ title: "Too short" }));
    let frame = await step(setup, () => setup.mockInput.typeText("x"));
    expect(frame).not.toContain("Too short");
    frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(lineWith(frame, "Too short")).toBe("Too short");
  });

  test("enter in a one-line field submits, with the values and whether they changed", async () => {
    const { setup, seen } = await mountForm();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.typeText("!"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.submits).toEqual([
      { values: OPENED, changed: false },
      { values: { ...OPENED, title: "Fix bug!" }, changed: true },
    ]);
  });

  test("ctrl+s submits from any field; enter in a text area adds a line", async () => {
    const { setup, seen } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.submits).toEqual([]);
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(seen.submits).toHaveLength(1);
    expect(String(seen.submits[0]?.values.notes)).toContain("\n");
  });

  test("escape cancels, and says whether the values differ from those it opened with", async () => {
    const { setup, seen, pressEscape } = await mountForm();
    await pressEscape();
    await step(setup, () => setup.mockInput.typeText("x"));
    await pressEscape();
    await step(setup, () => setup.mockInput.pressBackspace());
    await pressEscape();
    expect(seen.cancels).toEqual([false, true, false]);
  });

  test("escape in an open select closes the list; the next one cancels the form", async () => {
    const { setup, seen, pressEscape } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    let frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(frame).toContain("Doing");
    frame = await pressEscape();
    expect(frame).not.toContain("Doing");
    expect(seen.cancels).toEqual([]);
    await pressEscape();
    expect(seen.cancels).toEqual([false]);
  });

  test("tab in an open select moves on and closes it", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    const frame = await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toBe("□ Urgent");
    expect(frame).not.toContain("Doing");
  });

  test("its buttons follow the fields: enter on Save submits, a click on Cancel cancels", async () => {
    const { setup, seen } = await mountForm(true);
    for (let i = 0; i < 4; i++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toBe("[ Save ] [ Cancel ]");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.submits).toHaveLength(1);
    const frame = await step(setup);
    const line = lineWith(frame, "Cancel ]");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(line, "Cancel"), rowOf(frame, "Cancel")),
    );
    expect(seen.cancels).toEqual([false]);
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toBe("Fix bug");
  });
});

describe("the changed flag", () => {
  test("compares every value with the one the form opened with", () => {
    expect(formChanged(OPENED, { ...OPENED })).toBe(false);
    expect(formChanged(OPENED, { ...OPENED, urgent: true })).toBe(true);
    expect(formChanged(OPENED, { ...OPENED, extra: "" })).toBe(true);
  });
});
