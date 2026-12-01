import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { act, useState } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { availableCommands } from "../../../src/tui/commands/available.ts";
import { captureConsole } from "../../../src/tui/console.ts";
import { ErrorBoundary } from "../../../src/tui/error-boundary.tsx";
import type { Step } from "../../../src/tui/widgets/commands.ts";
import {
  Form,
  type FormField,
  type FormValue,
  type FormValues,
  formChanged,
  MORE_BELOW,
} from "../../../src/tui/widgets/form.tsx";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { runContext } from "../shell/command-lists.tsx";
import {
  CURSOR,
  cellColours,
  columnOf,
  focusedButton,
  hintsOf,
  inKit,
  lines,
  lineWith,
  rowOf,
} from "./helpers.tsx";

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
  focusRequests: number;
  /** The fields focus left, in order. */
  leaves?: string[];
  /** The steps the form handed focus on with. */
  passes?: Step[];
}

interface Options {
  buttons?: boolean;
  focused?: boolean;
  opened?: FormValues;
  /** The messages the caller gives back on each submit. */
  answer?: (values: FormValues) => Record<string, string>;
  /** The form hands focus on at its ends instead of wrapping. */
  passFocus?: boolean;
}

interface Focus {
  focused: boolean;
  entry?: Step;
}

let setMessages: (messages: Record<string, string>) => void = () => {};
let setFields: (fields: readonly FormField[]) => void = () => {};
let setFocus: (focus: Focus) => void = () => {};

function FormUnderTest(props: { seen: Seen; options: Options }) {
  const { seen, options } = props;
  const [values, setValues] = useState(options.opened ?? OPENED);
  const [messages, setShown] = useState<Record<string, string>>({});
  const [fields, setShownFields] = useState(FIELDS);
  const [focus, setShownFocus] = useState<Focus | undefined>(undefined);
  setMessages = setShown;
  setFields = setShownFields;
  setFocus = setShownFocus;
  const focused = focus?.focused ?? options.focused;
  return (
    <box flexDirection="column" width={30}>
      <Form
        fields={fields}
        values={values}
        onChange={(key: string, value: FormValue) => setValues((was) => ({ ...was, [key]: value }))}
        messages={messages}
        onSubmit={(submitted, changed) => {
          seen.submits.push({ values: submitted, changed });
          if (options.answer !== undefined) setShown(options.answer(submitted));
        }}
        onCancel={(changed) => seen.cancels.push(changed)}
        onFocusRequest={() => {
          seen.focusRequests++;
        }}
        {...(options.buttons === true ? { submitLabel: "Save", cancelLabel: "Cancel" } : {})}
        {...(focused === undefined ? {} : { focused })}
        {...(focus?.entry === undefined ? {} : { entry: focus.entry })}
        onFieldLeave={(key) => seen.leaves?.push(key)}
        {...(options.passFocus === true
          ? { onPassFocus: (step: Step) => seen.passes?.push(step) }
          : {})}
      />
    </box>
  );
}

async function mountForm(buttons = false, options: Options = {}) {
  const seen: Seen = { submits: [], cancels: [], focusRequests: 0, leaves: [], passes: [] };
  const clock = new ManualClock();
  const setup = await mount(
    inKit(<FormUnderTest seen={seen} options={{ buttons, ...options }} />),
    {
      clock,
      height: 16,
    },
  );
  await step(setup);
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { setup, seen, pressEscape };
}

/** The frame line where the focused renderable starts, without a text field's left edge bar. */
function focusedLine(setup: Mounted): string {
  const focused = setup.renderer.currentFocusedRenderable;
  if (focused === null) return "nothing";
  return (lines(setup.captureCharFrame())[focused.y]?.trim() ?? "").replace(/^[│┃]/, "");
}

describe("a form", () => {
  test("draws each field under its label", async () => {
    const { setup } = await mountForm();
    expect(lines(setup.captureCharFrame()).slice(0, 8)).toEqual([
      "Title",
      "┃Fix bug",
      "Notes",
      "│Some notes",
      "│",
      "Status",
      "To do                       ▾",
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
      "To do                       ▾",
      "□ Urgent",
      "Fix bug",
      "□ Urgent",
    ]);
  });

  test("down and up walk the fields too and stop at the ends; a text area keeps them until its cursor is on its last or first row", async () => {
    const { setup, seen } = await mountForm(false, { opened: { ...OPENED, notes: "one\ntwo" } });
    const press = async (arrow: "up" | "down") => {
      await step(setup, () => setup.mockInput.pressArrow(arrow));
      return focusedLine(setup);
    };
    expect(await press("down")).toBe("one");
    expect(await press("down")).toBe("one");
    await step(setup, () => setup.mockInput.typeText("!"));
    expect(await press("down")).toBe("To do                       ▾");
    expect(await press("down")).toBe("□ Urgent");
    expect(await press("down")).toBe("□ Urgent");
    expect(await press("up")).toBe("To do                       ▾");
    expect(await press("up")).toBe("one");
    expect(await press("up")).toBe("one");
    expect(await press("up")).toBe("Fix bug");
    expect(await press("up")).toBe("Fix bug");
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(seen.submits[0]?.values.notes).toBe("one\n!two");
  });

  test("a text area that scrolls keeps down until its cursor is on its last line, out of view at first", async () => {
    const { setup } = await mountForm(false, { opened: { ...OPENED, notes: "1\n2\n3\n4" } });
    await step(setup, () => setup.mockInput.pressArrow("down"));
    for (let line = 1; line < 4; line++) {
      await step(setup, () => setup.mockInput.pressArrow("down"));
      expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    }
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedLine(setup)).toBe("To do                       ▾");
  });

  test("left and right stay with a text field and step a select; on the buttons they move between them", async () => {
    const { setup, seen } = await mountForm(true);
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.typeText("x"));
    expect(focusedLine(setup)).toBe("Fix buxg");
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(focusedLine(setup)).toStartWith("Doing");
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ Save ]");
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    await step(setup, () => setup.mockInput.pressArrow("left"));
    expect(focusedButton(setup)).toBe("[ Save ]");
    await step(setup, () => setup.mockInput.pressArrow("left"));
    expect(focusedButton(setup)).toBe("[ Save ]");
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(focusedLine(setup)).toBe("□ Urgent");
    expect(seen.submits).toEqual([]);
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
    expect(focusedLine(setup)).toBe(`${CURSOR} To do`);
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

  test("a message is drawn in the error colour", async () => {
    const { setup } = await mountForm();
    const frame = await step(setup, () => setMessages({ status: "Pick a status" }));
    const line = lineWith(frame, "Pick a status");
    const start = columnOf(line, "Pick a status");
    const cells = cellColours(setup.captureSpans(), rowOf(frame, "Pick a status"));
    const glyphs = cells.slice(start, start + "Pick a status".length).filter((c) => c.char !== " ");
    expect(new Set(glyphs.map((cell) => cell.fg))).toEqual(new Set([DARK.colours.error]));
  });

  test("a new message for a field that changed shows at once", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setMessages({ title: "Too short" }));
    let frame = await step(setup, () => setup.mockInput.typeText("x"));
    expect(frame).not.toContain("Too short");
    frame = await step(setup, () => setMessages({ title: "Taken" }));
    expect(lineWith(frame, "Taken")).toBe("Taken");
  });

  test("focus leaving a field is reported: by tab, by a click, and by the form losing focus", async () => {
    const { setup, seen } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    const frame = setup.captureCharFrame();
    await step(setup, () => setup.mockMouse.click(2, rowOf(frame, "Urgent")));
    await step(setup, () => setFocus({ focused: false }));
    expect(seen.leaves).toEqual(["title", "notes", "urgent"]);
  });

  test("handed the ends, tab past the last stop and shift+tab before the first pass focus on", async () => {
    const { setup, seen } = await mountForm(false, { passFocus: true });
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    expect(focusedLine(setup)).toBe("Fix bug");
    for (let i = 0; i < 4; i++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toBe("□ Urgent");
    expect(seen.passes).toEqual([-1, 1]);
  });

  test("focus that comes back lands on the first stop or the last, as the entry says", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setFocus({ focused: false }));
    await step(setup, () => setFocus({ focused: true, entry: -1 }));
    expect(focusedLine(setup)).toBe("□ Urgent");
    await step(setup, () => setFocus({ focused: false, entry: -1 }));
    await step(setup, () => setFocus({ focused: true, entry: 1 }));
    expect(focusedLine(setup)).toBe("Fix bug");
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setFocus({ focused: false }));
    await step(setup, () => setFocus({ focused: true }));
    expect(focusedLine(setup)).toBe("Some notes");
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

  test("up and down past the ends of an open select's list stay in the list", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(focusedLine(setup)).toBe(`${CURSOR} To do`);
    for (let at = 0; at < 3; at++) await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedLine(setup)).toBe("To do");
    expect(setup.captureCharFrame()).toContain(`${CURSOR} Done`);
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

let setRoomMessages: (messages: Record<string, string>) => void = () => {};

/** A form in a column `room` rows high, or as high as the screen. */
function FormInRoom(props: {
  room?: number;
  fields?: readonly FormField[];
  buttons?: boolean;
  submits: FormValues[];
}) {
  const [values, setValues] = useState(OPENED);
  const [messages, setShown] = useState<Record<string, string>>({});
  setRoomMessages = setShown;
  return (
    <box flexDirection="column" width={30} height={props.room ?? "100%"}>
      <Form
        fields={props.fields ?? FIELDS}
        values={values}
        onChange={(key: string, value: FormValue) => setValues((was) => ({ ...was, [key]: value }))}
        messages={messages}
        onSubmit={(submitted) => props.submits.push(submitted)}
        onCancel={() => {}}
        {...(props.buttons === false ? {} : { submitLabel: "Save", cancelLabel: "Cancel" })}
      />
    </box>
  );
}

async function mountInRoom(
  room: number | undefined,
  more: { fields?: readonly FormField[]; buttons?: boolean } = {},
) {
  const submits: FormValues[] = [];
  const setup = await mount(
    inKit(<FormInRoom submits={submits} {...(room === undefined ? {} : { room })} {...more} />),
    { height: 16 },
  );
  await step(setup);
  return { setup, submits };
}

/** What the focused part shows, once it is wholly inside the top `rows` rows of the screen. */
function focusedInView(setup: Mounted, rows: number): string {
  const focused = setup.renderer.currentFocusedRenderable;
  if (focused === null) return "nothing";
  if (focused.y < 0 || focused.y + focused.height > rows) return `off screen at row ${focused.y}`;
  const shown = lines(setup.captureCharFrame());
  const field = (shown[focused.y]?.trim() ?? "").replace(/^[│┃]/, "");
  if (field.startsWith("[")) return focusedButton(setup);
  // A field's label is the line above it, a checkbox its own.
  return field.startsWith("□") ? field : `${shown[focused.y - 1]}: ${field}`;
}

describe("a form taller than its room", () => {
  const ROOM = 4;
  const WALK = [
    "Title: Fix bug",
    "Notes: Some notes",
    "Status: To do                       ▾",
    "□ Urgent",
    "[ Save ]",
    "[ Cancel ]",
  ];

  test("scrolls each stop that tab or shift+tab focuses into view, and draws nothing past it", async () => {
    const { setup } = await mountInRoom(ROOM);
    const forth = [focusedInView(setup, ROOM)];
    for (let i = 0; i < WALK.length; i++) {
      const frame = await step(setup, () => setup.mockInput.pressTab());
      forth.push(focusedInView(setup, ROOM));
      expect(lines(frame).slice(ROOM).join("")).toBe("");
    }
    expect(forth).toEqual([...WALK, ...WALK.slice(0, 1)]);
    const back = [];
    for (let i = 0; i < WALK.length; i++) {
      await step(setup, () => setup.mockInput.pressTab({ shift: true }));
      back.push(focusedInView(setup, ROOM));
    }
    expect(back).toEqual([...WALK].reverse());
  });

  test("a click on a field partly in view focuses it and scrolls all of it into view", async () => {
    const room = ROOM + 1;
    const { setup } = await mountInRoom(room);
    const frame = setup.captureCharFrame();
    expect(lines(frame).slice(0, room)).toEqual([
      "Title",
      "┃Fix bug",
      "Notes",
      "│Some notes",
      MORE_BELOW,
    ]);
    await step(setup, () => setup.mockMouse.click(2, rowOf(frame, "Some notes")));
    expect(focusedInView(setup, room)).toBe("Notes: Some notes");
    // The top row is the field's label: the title, cut, goes rather than show without its own.
    expect(lines(setup.captureCharFrame()).slice(0, room)).toEqual([
      "Notes",
      "┃Some notes",
      "┃",
      "Status",
      MORE_BELOW,
    ]);
  });

  test("a click on a scrolled button presses it", async () => {
    const { setup, submits } = await mountInRoom(ROOM);
    for (let i = 0; i < 5; i++) await step(setup, () => setup.mockInput.pressTab());
    const frame = await step(setup);
    const line = lineWith(frame, "[ Save ]");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(line, "Save"), rowOf(frame, "[ Save ]")),
    );
    expect(submits).toHaveLength(1);
  });

  test("a message that takes focus to a field out of view scrolls the field and the message into view", async () => {
    const { setup } = await mountInRoom(ROOM);
    await step(setup, () => setRoomMessages({ urgent: "Say why" }));
    // The scroll follows the message's row in the frame after the one that lays it out.
    const frame = await step(setup);
    expect(focusedInView(setup, ROOM)).toBe("□ Urgent");
    // At the end nothing lies below, so the cue goes; the status field goes whole, label and all.
    expect(lines(frame).slice(0, ROOM)).toEqual(["□ Urgent", "Say why", "[ Save ] [ Cancel ]", ""]);
  });

  test("a message that moves to a field above the focused one scrolls that field's label into view", async () => {
    const { setup } = await mountInRoom(ROOM);
    await step(setup, () => setRoomMessages({ title: "Needs a title" }));
    for (let i = 0; i < 5; i++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedInView(setup, ROOM)).toBe("[ Cancel ]");
    await step(setup, () => setRoomMessages({ status: "Pick one" }));
    // The fields' new sizes are laid out in that frame, and the scroll follows in the next.
    const frame = await step(setup);
    expect(focusedInView(setup, ROOM)).toBe("Status: To do                       ▾");
    expect(lines(frame).slice(0, ROOM)).toEqual([
      "Status",
      "To do                       ▾",
      "Pick one",
      MORE_BELOW,
    ]);
  });

  test("an open select in a scrolled form opens inside the room, its cursor in view", async () => {
    const { setup } = await mountInRoom(ROOM);
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    expect(rowOf(setup.captureCharFrame(), "To do")).toBe(1);
    await act(async () => setup.mockInput.pressEnter());
    await act(async () => setup.renderOnce());
    let frame = await step(setup);
    const cursor = () => lines(frame).findIndex((line) => line.includes(`${CURSOR} `));
    // The list scrolls in the rows left, its scrollbar beside the options.
    const option = () => lineWith(frame, `${CURSOR} `).replace(/[█▀▄]/g, "").trim();
    const seen = [option()];
    expect(cursor()).toBeLessThan(ROOM);
    for (let i = 0; i < 2; i++) {
      frame = await step(setup, () => setup.mockInput.pressArrow("down"));
      seen.push(option());
      expect(cursor()).toBeLessThan(ROOM);
    }
    expect(seen).toEqual([`${CURSOR} To do`, `${CURSOR} Doing`, `${CURSOR} Done`]);
    expect(lines(frame).slice(ROOM).join("")).toBe("");
  });

  test("a screen that shrinks keeps the focused stop in view; one that grows shows the form from its top", async () => {
    const { setup } = await mountInRoom(undefined);
    for (let i = 0; i < 5; i++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedInView(setup, 16)).toBe("[ Cancel ]");
    await step(setup, () => setup.renderer.resize(40, 3));
    await step(setup);
    expect(focusedInView(setup, 3)).toBe("[ Cancel ]");
    await step(setup, () => setup.renderer.resize(40, 16));
    const frame = await step(setup);
    expect(lines(frame)[0]).toBe("Title");
    expect(focusedInView(setup, 16)).toBe("[ Cancel ]");
  });
});

describe("a form that fits its room", () => {
  test("clips nothing: an open select's list reaches past the last field", async () => {
    const fields = FIELDS.filter((field) => field.key === "title" || field.key === "status");
    const { setup } = await mountInRoom(10, { fields, buttons: false });
    await step(setup, () => setup.mockInput.pressTab());
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(rowOf(frame, "Done")).toBe(rowOf(frame, "To do") + 3);
  });
});

describe("the changed flag", () => {
  test("compares every field's value with the one the form opened with", () => {
    expect(formChanged(FIELDS, OPENED, { ...OPENED })).toBe(false);
    expect(formChanged(FIELDS, OPENED, { ...OPENED, urgent: true })).toBe(true);
    expect(formChanged(FIELDS, OPENED, { ...OPENED, notes: "" })).toBe(true);
  });

  test("takes a field the opening values leave out as its kind's empty value", () => {
    const opened = { title: "Fix bug" };
    expect(formChanged(FIELDS, opened, { ...opened, urgent: false, notes: "" })).toBe(false);
    expect(formChanged(FIELDS, opened, { ...opened, urgent: true })).toBe(true);
  });

  test("a checkbox the form opened without, toggled on and off again, is no change", async () => {
    const { setup, seen, pressEscape } = await mountForm(false, { opened: { title: "Fix bug" } });
    for (let i = 0; i < 3; i++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toBe("□ Urgent");
    await step(setup, () => setup.mockInput.pressKey(" "));
    await step(setup, () => setup.mockInput.pressKey(" "));
    await pressEscape();
    expect(seen.cancels).toEqual([false]);
  });
});

describe("a form's messages", () => {
  test("an empty message is none: no row, and it takes no focus", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setup.mockInput.pressTab());
    const frame = await step(setup, () => setMessages({ title: "", notes: "" }));
    expect(lines(frame).slice(0, 4)).toEqual(["Title", "│Fix bug", "Notes", "┃Some notes"]);
    expect(focusedLine(setup)).toBe("Some notes");
  });

  test("a message wider than the form wraps under its field, whole", async () => {
    const { setup } = await mountForm();
    const message = "a title is one line of at most two hundred characters";
    const frame = await step(setup, () => setMessages({ title: message }));
    expect(lines(frame).slice(0, 5)).toEqual([
      "Title",
      "┃Fix bug",
      "a title is one line of at most",
      "two hundred characters",
      "Notes",
    ]);
  });

  test("a field that comes or goes moves no focus to a message", async () => {
    const { setup } = await mountForm();
    await step(setup, () => setMessages({ title: "Too short" }));
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toStartWith("To do");
    await step(setup, () => setFields(FIELDS.slice(0, 3)));
    expect(focusedLine(setup)).toStartWith("To do");
    await step(setup, () => setFields(FIELDS));
    expect(focusedLine(setup)).toStartWith("To do");
  });

  test("a submit that comes back with the same message moves focus to its field again", async () => {
    const { setup } = await mountForm(false, { answer: () => ({ title: "Too short" }) });
    await step(setup, () => setup.mockInput.pressEnter());
    expect(focusedLine(setup)).toBe("Fix bug");
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(focusedLine(setup)).toBe("Fix bug");
  });
});

describe("a picker field", () => {
  /** The fields with a picker last, whose `onOpen` records the value and picks `next`. */
  function withPicker(opened: string[], next: string): readonly FormField[] {
    return [
      ...FIELDS,
      {
        kind: "picker",
        key: "people",
        label: "People",
        describe: (value) => (value === "" ? "nobody" : `picked ${value}`),
        onOpen: (value, change) => {
          opened.push(value);
          change(next);
        },
      },
    ];
  }

  test("shows what its value describes; enter, space and a click open it, and the pick is a change", async () => {
    const { setup, seen } = await mountForm();
    const opened: string[] = [];
    await step(setup, () => setFields(withPicker(opened, "ana")));
    expect(lineWith(setup.captureCharFrame(), "nobody")).toContain("▸");
    for (let i = 0; i < 4; i++) await step(setup, () => setup.mockInput.pressTab());
    expect(focusedLine(setup)).toStartWith("nobody");
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressKey(" "));
    expect(opened).toEqual(["", "ana"]);
    const frame = setup.captureCharFrame();
    lineWith(frame, "picked ana");
    await step(setup, () => setup.mockMouse.click(1, rowOf(frame, "picked ana")));
    expect(opened).toEqual(["", "ana", "ana"]);
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(seen.submits.at(-1)).toEqual({ values: { ...OPENED, people: "ana" }, changed: true });
  });
});

describe("the footer over a form", () => {
  test("shows an open select's keys over the form's", async () => {
    const seen: Seen = { submits: [], cancels: [], focusRequests: 0 };
    const { setup, keymap } = await mountApp(mount, {
      renderer: { width: 140, height: 24 },
      children: (
        <box height={14}>
          <FormUnderTest seen={seen} options={{}} />
        </box>
      ),
    });
    await step(setup);
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressEnter());
    const hints = hintsOf(keymap);
    expect(hints).toContain("esc Close");
    expect(hints.indexOf("esc Close")).toBeLessThan(hints.indexOf("tab Next"));
    expect(hints).not.toContain("esc Cancel");
  });
});

describe("the arrow moves a form offers", () => {
  test("are only those with a stop that way, and the footer never shows left or right", async () => {
    const seen: Seen = { submits: [], cancels: [], focusRequests: 0 };
    const harness = await mountApp(mount, {
      renderer: { width: 140, height: 24 },
      children: (
        <box height={14}>
          <FormUnderTest seen={seen} options={{ buttons: true }} />
        </box>
      ),
    });
    const { setup, keymap } = harness;
    await step(setup);
    const offered = () =>
      availableCommands(runContext(harness))
        .map(({ spec }) => spec.id)
        .filter((id) => /^form\.(up|down|left|right)$/.test(id))
        .sort();
    expect(offered()).toEqual(["form.down"]);
    for (let i = 0; i < 4; i++) await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(focusedButton(setup)).toBe("[ Save ]");
    expect(offered()).toEqual(["form.down", "form.right", "form.up"]);
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(focusedButton(setup)).toBe("[ Cancel ]");
    expect(offered()).toEqual(["form.left", "form.up"]);
    expect(hintsOf(keymap).some((hint) => /[←→]/.test(hint))).toBe(false);
  });
});

describe("a form without focus", () => {
  test("focuses no field and takes no keys; a click asks for focus", async () => {
    const { setup, seen } = await mountForm(false, { focused: false });
    expect(setup.renderer.currentFocusedRenderable).toBeNull();
    await step(setup, () => setup.mockInput.typeText("x"));
    await step(setup, () => setup.mockInput.pressKey("s", { ctrl: true }));
    expect(seen.submits).toEqual([]);
    const frame = setup.captureCharFrame();
    await step(setup, () => setup.mockMouse.click(2, rowOf(frame, "Fix bug")));
    expect(seen.focusRequests).toBe(1);
  });
});

describe("a form with nothing to focus", () => {
  test("is refused when it is drawn", async () => {
    const restore = captureConsole(createLogger({ folder: freshHome(), front: "tui" }));
    const errors: unknown[] = [];
    try {
      await mount(
        inKit(
          <ErrorBoundary onError={(error) => errors.push(error)}>
            <Form
              fields={[]}
              values={{}}
              onChange={() => {}}
              onSubmit={() => {}}
              onCancel={() => {}}
            />
          </ErrorBoundary>,
        ),
      );
    } finally {
      restore();
    }
    expect(String(errors[0])).toContain("a form needs a field or a button");
  });
});
