import { describe, expect, test } from "bun:test";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import {
  type EditingFamily,
  editingFamily,
  type FieldKind,
  fieldKeyBindings,
  userEditingFamily,
} from "../../../src/tui/editing/keys.ts";
import { freshHome } from "../../workspace.ts";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { INPUT_TEXT, InputField, mountField, TEXTAREA_TEXT } from "./fields.tsx";

const mount = mountPerTest();

type Modifiers = { shift?: boolean; ctrl?: boolean; meta?: boolean; super?: boolean };
type Press = readonly [name: string, modifiers?: Modifiers];

const ctrl = { ctrl: true };
const meta = { meta: true };
const cmd = { super: true };
const shift = { shift: true };
const ctrlShift = { ctrl: true, shift: true };
const metaShift = { meta: true, shift: true };
const cmdShift = { super: true, shift: true };

type Move =
  | "select all"
  | "word backward"
  | "word forward"
  | "line start"
  | "line end"
  | "document start"
  | "document end"
  | "delete to line start"
  | "select to line start"
  | "select to line end"
  | "select to document start"
  | "select to document end"
  | "select word backward"
  | "select word forward";

const MOVES: Record<EditingFamily, Record<Move, readonly Press[]>> = {
  mac: {
    "select all": [["a", cmd]],
    "word backward": [
      ["ARROW_LEFT", meta],
      ["ARROW_LEFT", ctrl],
    ],
    "word forward": [
      ["ARROW_RIGHT", meta],
      ["ARROW_RIGHT", ctrl],
    ],
    "line start": [
      ["a", ctrl],
      ["ARROW_LEFT", cmd],
    ],
    "line end": [
      ["e", ctrl],
      ["ARROW_RIGHT", cmd],
    ],
    "document start": [["HOME"], ["ARROW_UP", cmd]],
    "document end": [["END"], ["ARROW_DOWN", cmd]],
    "delete to line start": [
      ["\b", cmd],
      ["u", ctrl],
    ],
    "select to line start": [
      ["a", ctrlShift],
      ["ARROW_LEFT", cmdShift],
    ],
    "select to line end": [
      ["e", ctrlShift],
      ["ARROW_RIGHT", cmdShift],
    ],
    "select to document start": [
      ["HOME", shift],
      ["ARROW_UP", cmdShift],
    ],
    "select to document end": [
      ["END", shift],
      ["ARROW_DOWN", cmdShift],
    ],
    "select word backward": [["ARROW_LEFT", metaShift]],
    "select word forward": [["ARROW_RIGHT", metaShift]],
  },
  pc: {
    "select all": [["a", ctrl]],
    "word backward": [["ARROW_LEFT", ctrl]],
    "word forward": [["ARROW_RIGHT", ctrl]],
    "line start": [["HOME"]],
    "line end": [["END"]],
    "document start": [["HOME", ctrl]],
    "document end": [["END", ctrl]],
    "delete to line start": [
      ["u", ctrl],
      ["\b", cmd],
    ],
    "select to line start": [["HOME", shift]],
    "select to line end": [["END", shift]],
    "select to document start": [["HOME", ctrlShift]],
    "select to document end": [["END", ctrlShift]],
    "select word backward": [["ARROW_LEFT", ctrlShift]],
    "select word forward": [["ARROW_RIGHT", ctrlShift]],
  },
};

const UNDO: Record<EditingFamily, { undo: readonly Press[]; redo: readonly Press[] }> = {
  mac: {
    undo: [
      ["z", cmd],
      ["-", ctrl],
    ],
    redo: [
      ["z", { super: true, shift: true }],
      [".", ctrl],
    ],
  },
  pc: {
    undo: [["z", ctrl]],
    redo: [
      ["y", ctrl],
      ["z", { ctrl: true, shift: true }],
    ],
  },
};

type Result = { text: string; cursor: number; selected: string };

// The cursor starts inside the second word of the last line, so every move has somewhere to go.
const START: Record<FieldKind, { text: string; cursor: number }> = {
  input: { text: INPUT_TEXT, cursor: INPUT_TEXT.length - 3 },
  textarea: { text: TEXTAREA_TEXT, cursor: TEXTAREA_TEXT.length - 3 },
};

// A backward selection holds the character after the cursor too (row K10 of the OpenTUI notes).
const EXPECTED: Record<FieldKind, Record<Move, Result>> = {
  input: {
    "select all": { text: INPUT_TEXT, cursor: 13, selected: INPUT_TEXT },
    "word backward": { text: INPUT_TEXT, cursor: 8, selected: "" },
    "word forward": { text: INPUT_TEXT, cursor: 13, selected: "" },
    "line start": { text: INPUT_TEXT, cursor: 0, selected: "" },
    "line end": { text: INPUT_TEXT, cursor: 13, selected: "" },
    "document start": { text: INPUT_TEXT, cursor: 0, selected: "" },
    "document end": { text: INPUT_TEXT, cursor: 13, selected: "" },
    "delete to line start": { text: "ree", cursor: 0, selected: "" },
    "select to line start": { text: INPUT_TEXT, cursor: 0, selected: "one two thr" },
    "select to line end": { text: INPUT_TEXT, cursor: 13, selected: "ree" },
    "select to document start": { text: INPUT_TEXT, cursor: 0, selected: "one two thr" },
    "select to document end": { text: INPUT_TEXT, cursor: 13, selected: "ree" },
    "select word backward": { text: INPUT_TEXT, cursor: 8, selected: "thr" },
    "select word forward": { text: INPUT_TEXT, cursor: 13, selected: "ree" },
  },
  textarea: {
    "select all": { text: TEXTAREA_TEXT, cursor: 18, selected: TEXTAREA_TEXT },
    "word backward": { text: TEXTAREA_TEXT, cursor: 14, selected: "" },
    "word forward": { text: TEXTAREA_TEXT, cursor: 18, selected: "" },
    "line start": { text: TEXTAREA_TEXT, cursor: 8, selected: "" },
    "line end": { text: TEXTAREA_TEXT, cursor: 18, selected: "" },
    "document start": { text: TEXTAREA_TEXT, cursor: 0, selected: "" },
    "document end": { text: TEXTAREA_TEXT, cursor: 18, selected: "" },
    "delete to line start": { text: "one two\nour", cursor: 8, selected: "" },
    "select to line start": { text: TEXTAREA_TEXT, cursor: 8, selected: "three fo" },
    "select to line end": { text: TEXTAREA_TEXT, cursor: 18, selected: "our" },
    "select to document start": { text: TEXTAREA_TEXT, cursor: 0, selected: "one two\nthree fo" },
    "select to document end": { text: TEXTAREA_TEXT, cursor: 18, selected: "our" },
    "select word backward": { text: TEXTAREA_TEXT, cursor: 14, selected: "fo" },
    "select word forward": { text: TEXTAREA_TEXT, cursor: 18, selected: "our" },
  },
};

function describePress([name, modifiers = {}]: Press): string {
  const held = Object.entries(modifiers)
    .filter(([, on]) => on)
    .map(([modifier]) => modifier);
  return [...held, name === "\b" ? "backspace" : name.toLowerCase()].join("+");
}

describe("the family", () => {
  test("follows the platform, and the setting overrides it", () => {
    expect([
      editingFamily("platform", "darwin"),
      editingFamily("platform", "linux"),
      editingFamily("platform", "win32"),
      editingFamily("mac", "linux"),
      editingFamily("pc", "darwin"),
    ]).toEqual(["mac", "pc", "pc", "mac", "pc"]);
  });

  test("comes from settings.json, and from the platform when the file does not read", async () => {
    const home = freshHome();
    const env = { HACOPA_HOME: home };
    expect(userEditingFamily(env, "darwin")).toBe("mac");
    writeFileSync(join(home, "settings.json"), '{"editingKeys":"pc"}');
    expect(userEditingFamily(env, "darwin")).toBe("pc");
    writeFileSync(join(home, "settings.json"), "{");
    expect(userEditingFamily(env, "darwin")).toBe("mac");
    expect(userEditingFamily(env, "linux")).toBe("pc");
  });
});

describe("a field's key bindings", () => {
  test("hold return to submit for an input, and only the family's overrides", () => {
    const submit = { name: "return", action: "submit" } as const;
    expect(fieldKeyBindings("mac", "input")).toEqual([submit]);
    expect(fieldKeyBindings("mac", "textarea")).toEqual([]);
    expect(fieldKeyBindings("pc", "input")).toEqual([
      submit,
      ...fieldKeyBindings("pc", "textarea"),
    ]);
    expect(fieldKeyBindings("pc", "textarea").some((binding) => binding.name === "return")).toBe(
      false,
    );
  });

  for (const family of ["mac", "pc"] as const) {
    test(`enter submits an input with the ${family} bindings`, async () => {
      let submits = 0;
      const { setup } = await mountApp(mount, {
        editingKeys: family,
        children: <InputField onSubmit={() => void submits++} />,
      });
      await step(setup, () => setup.mockInput.pressEnter());
      expect(submits).toBe(1);
    });
  }
});

test("the families differ on ctrl+a, home and ctrl+z", async () => {
  async function pressed(family: EditingFamily, presses: Press[]) {
    const { setup, editor } = await mountField(mount, family, "textarea");
    const results: string[] = [];
    for (const press of presses) {
      await step(setup, () => {
        editor().setText(TEXTAREA_TEXT);
        editor().cursorOffset = START.textarea.cursor;
      });
      await step(setup, () => setup.mockInput.pressKey("x"));
      await step(setup, () => setup.mockInput.pressKey(press[0], press[1]));
      results.push(`${editor().cursorOffset} ${JSON.stringify(editor().getSelectedText())}`);
    }
    return results;
  }
  const presses: Press[] = [["a", ctrl], ["HOME"], ["z", ctrl]];
  expect({ mac: await pressed("mac", presses), pc: await pressed("pc", presses) }).toEqual({
    mac: ['8 ""', '0 ""', '16 ""'],
    pc: ['19 "one two\\nthree fxour"', '8 ""', '15 ""'],
  });
});

for (const family of ["mac", "pc"] as const) {
  for (const kind of ["input", "textarea"] as const) {
    describe(`the ${family} family in an ${kind}`, () => {
      test("each move, selection and deletion key does its action", async () => {
        const { setup, editor } = await mountField(mount, family, kind);
        const results: Record<string, Result> = {};
        const expected: Record<string, Result> = {};
        for (const [move, presses] of Object.entries(MOVES[family]) as [Move, Press[]][]) {
          for (const press of presses) {
            const label = `${move}: ${describePress(press)}`;
            await step(setup, () => {
              editor().setText(START[kind].text);
              editor().cursorOffset = START[kind].cursor;
            });
            await step(setup, () => setup.mockInput.pressKey(press[0], press[1]));
            results[label] = {
              text: editor().plainText,
              cursor: editor().cursorOffset,
              selected: editor().getSelectedText(),
            };
            expected[label] = EXPECTED[kind][move];
          }
        }
        expect(results).toEqual(expected);
      });

      test("a line or document move drops a selection and goes where it goes without one", async () => {
        const { setup, editor } = await mountField(mount, family, kind);
        const [selectWord] = MOVES[family]["select word backward"];
        if (selectWord === undefined) throw new Error("no select word backward key");
        const moves = ["line start", "line end", "document start", "document end"] as const;
        const results: Record<string, Result> = {};
        const expected: Record<string, Result> = {};
        for (const move of moves) {
          for (const press of MOVES[family][move]) {
            const label = `${move}: ${describePress(press)}`;
            await step(setup, () => {
              editor().setText(START[kind].text);
              editor().cursorOffset = START[kind].cursor;
            });
            await step(setup, () => setup.mockInput.pressKey(selectWord[0], selectWord[1]));
            expect(editor().getSelectedText()).not.toBe("");
            await step(setup, () => setup.mockInput.pressKey(press[0], press[1]));
            results[label] = {
              text: editor().plainText,
              cursor: editor().cursorOffset,
              selected: editor().getSelectedText(),
            };
            expected[label] = EXPECTED[kind][move];
          }
        }
        expect(results).toEqual(expected);
      });

      test("undo and redo", async () => {
        const { setup, editor } = await mountField(mount, family, kind);
        const results: Record<string, string[]> = {};
        const { undo, redo } = UNDO[family];
        for (const undoKey of undo) {
          for (const redoKey of redo) {
            await step(setup, () => {
              editor().setText(START[kind].text);
              editor().cursorOffset = START[kind].text.length;
            });
            await step(setup, () => setup.mockInput.pressKey("x"));
            const typed = editor().plainText;
            await step(setup, () => setup.mockInput.pressKey(undoKey[0], undoKey[1]));
            const undone = editor().plainText;
            await step(setup, () => setup.mockInput.pressKey(redoKey[0], redoKey[1]));
            results[`${describePress(undoKey)} then ${describePress(redoKey)}`] = [
              typed,
              undone,
              editor().plainText,
            ];
          }
        }
        const text = START[kind].text;
        expect(Object.values(results)).toEqual(
          Object.keys(results).map(() => [`${text}x`, text, `${text}x`]),
        );
      });
    });
  }
}
