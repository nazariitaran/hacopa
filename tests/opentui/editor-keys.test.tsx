import { describe, expect, test } from "bun:test";
import {
  defaultTextareaKeyBindings,
  type EditBufferRenderable,
  type InputKeyBinding,
} from "@opentui/core";
import type { TestRendererOptions } from "@opentui/core/testing";
import { testRender } from "@opentui/react/test-utils";
import { act, type ReactNode } from "react";
import { renderersPerTest, type Setup, step } from "./harness.ts";

const mount = renderersPerTest();

type Modifiers = { shift?: boolean; ctrl?: boolean; meta?: boolean; super?: boolean };

function editor(setup: Setup): EditBufferRenderable {
  const focused = setup.renderer.currentFocusedEditor;
  if (focused === null) throw new Error("no focused editor");
  return focused;
}

describe("keyBindings on an input", () => {
  async function submitsOnEnter(keyBindings?: InputKeyBinding[]): Promise<number> {
    let submits = 0;
    const setup = await mount(
      <input
        focused
        value="abc"
        onSubmit={() => {
          submits++;
        }}
        {...(keyBindings === undefined ? {} : { keyBindings })}
      />,
    );
    await step(setup, () => setup.mockInput.pressEnter());
    return submits;
  }

  test("enter submits an input with its own bindings", async () => {
    expect(await submitsOnEnter()).toBe(1);
  });

  test("with custom bindings set, enter does not submit", async () => {
    expect(await submitsOnEnter([{ name: "g", ctrl: true, action: "buffer-home" }])).toBe(0);
  });

  test("custom bindings that list return as submit keep enter submitting", async () => {
    expect(
      await submitsOnEnter([
        { name: "g", ctrl: true, action: "buffer-home" },
        { name: "return", action: "submit" },
      ]),
    ).toBe(1);
  });

  test("custom bindings are merged over the defaults, so the default keys still work", async () => {
    const setup = await mount(
      <input
        focused
        value="abc"
        keyBindings={[{ name: "g", ctrl: true, action: "buffer-home" }]}
      />,
    );
    await step(setup, () => setup.mockInput.pressArrow("left"));
    expect(editor(setup).cursorOffset).toBe(2);
    await step(setup, () => setup.mockInput.pressKey("g", { ctrl: true }));
    expect(editor(setup).cursorOffset).toBe(0);
  });

  test("the textarea defaults bind return to a new line, not to submit", () => {
    const onReturn = defaultTextareaKeyBindings.filter(
      (binding) => binding.name === "return" && !binding.ctrl && !binding.meta && !binding.super,
    );
    expect(onReturn.map((binding) => binding.action)).toEqual(["newline"]);
  });
});

type Result = { text: string; cursor: number; selected: string };

// Many renderers per test: each one is disposed before the next mounts.
async function once<T>(
  node: ReactNode,
  options: TestRendererOptions,
  run: (setup: Setup) => Promise<T>,
): Promise<T> {
  const setup = await testRender(node, { width: 40, height: 6, ...options });
  try {
    await setup.renderOnce();
    return await run(setup);
  } finally {
    await act(async () => {
      await setup.dispose();
    });
  }
}

async function pressIn(
  element: "input" | "textarea",
  name: string,
  modifiers: Modifiers = {},
): Promise<Result> {
  const text = element === "input" ? "one two three" : "one two\nthree four";
  return once(
    element === "input" ? (
      <input focused value={text} />
    ) : (
      <textarea focused initialValue={text} width={30} height={4} />
    ),
    { kittyKeyboard: true },
    async (setup) => {
      // Put the cursor inside the second word of the last line, so every move has somewhere to go.
      editor(setup).cursorOffset = text.length - 3;
      await step(setup, () => setup.mockInput.pressKey(name, modifiers));
      const field = editor(setup);
      return {
        text: field.plainText,
        cursor: field.cursorOffset,
        selected: field.getSelectedText(),
      };
    },
  );
}

describe("the default editor keys", () => {
  test("in an input", async () => {
    const results = {
      "ctrl+a": await pressIn("input", "a", { ctrl: true }),
      "ctrl+e": await pressIn("input", "e", { ctrl: true }),
      home: await pressIn("input", "HOME"),
      end: await pressIn("input", "END"),
      "meta+left": await pressIn("input", "ARROW_LEFT", { meta: true }),
      "meta+right": await pressIn("input", "ARROW_RIGHT", { meta: true }),
      "ctrl+left": await pressIn("input", "ARROW_LEFT", { ctrl: true }),
      "ctrl+right": await pressIn("input", "ARROW_RIGHT", { ctrl: true }),
      "super+left": await pressIn("input", "ARROW_LEFT", { super: true }),
      "super+right": await pressIn("input", "ARROW_RIGHT", { super: true }),
      "super+a": await pressIn("input", "a", { super: true }),
      "super+backspace": await pressIn("input", "\b", { super: true }),
      "ctrl+u": await pressIn("input", "u", { ctrl: true }),
    };
    expect(results).toEqual({
      "ctrl+a": { text: "one two three", cursor: 0, selected: "" },
      "ctrl+e": { text: "one two three", cursor: 13, selected: "" },
      home: { text: "one two three", cursor: 0, selected: "" },
      end: { text: "one two three", cursor: 13, selected: "" },
      "meta+left": { text: "one two three", cursor: 8, selected: "" },
      "meta+right": { text: "one two three", cursor: 13, selected: "" },
      "ctrl+left": { text: "one two three", cursor: 8, selected: "" },
      "ctrl+right": { text: "one two three", cursor: 13, selected: "" },
      "super+left": { text: "one two three", cursor: 0, selected: "" },
      "super+right": { text: "one two three", cursor: 13, selected: "" },
      "super+a": { text: "one two three", cursor: 13, selected: "one two three" },
      "super+backspace": { text: "ree", cursor: 0, selected: "" },
      "ctrl+u": { text: "ree", cursor: 0, selected: "" },
    });
  });

  test("in a textarea, home and end go to the ends of the whole text", async () => {
    const results = {
      "ctrl+a": await pressIn("textarea", "a", { ctrl: true }),
      "ctrl+e": await pressIn("textarea", "e", { ctrl: true }),
      home: await pressIn("textarea", "HOME"),
      end: await pressIn("textarea", "END"),
      "super+up": await pressIn("textarea", "ARROW_UP", { super: true }),
      "super+down": await pressIn("textarea", "ARROW_DOWN", { super: true }),
    };
    expect(results).toEqual({
      "ctrl+a": { text: "one two\nthree four", cursor: 8, selected: "" },
      "ctrl+e": { text: "one two\nthree four", cursor: 18, selected: "" },
      home: { text: "one two\nthree four", cursor: 0, selected: "" },
      end: { text: "one two\nthree four", cursor: 18, selected: "" },
      "super+up": { text: "one two\nthree four", cursor: 0, selected: "" },
      "super+down": { text: "one two\nthree four", cursor: 18, selected: "" },
    });
  });

  test("undo is super+z and ctrl+-, and ctrl+z does nothing", async () => {
    async function undoWith(name: string, modifiers: Modifiers): Promise<string> {
      return once(<input focused value="ab" />, { kittyKeyboard: true }, async (setup) => {
        await step(setup, () => setup.mockInput.pressKey("x"));
        await step(setup, () => setup.mockInput.pressKey(name, modifiers));
        return editor(setup).plainText;
      });
    }
    expect({
      "after typing x": "abx",
      "super+z": await undoWith("z", { super: true }),
      "ctrl+-": await undoWith("-", { ctrl: true }),
      "ctrl+z": await undoWith("z", { ctrl: true }),
    }).toEqual({
      "after typing x": "abx",
      "super+z": "ab",
      "ctrl+-": "ab",
      "ctrl+z": "abx",
    });
  });
});

describe("a selection made with shift and a key", () => {
  test("holds the character after the cursor as well, and a cut takes it too", async () => {
    async function select(element: "input" | "textarea", name: string): Promise<string[]> {
      const node =
        element === "input" ? (
          <input focused value="one two three" />
        ) : (
          <textarea focused initialValue="one two three" width={30} height={2} />
        );
      return once(node, { kittyKeyboard: true }, async (setup) => {
        // The cursor sits between "th" and "ree".
        editor(setup).cursorOffset = 10;
        await step(setup, () => setup.mockInput.pressKey(name, { shift: true }));
        const selected = editor(setup).getSelectedText();
        await step(setup, () => editor(setup).deleteSelection());
        return [selected, editor(setup).plainText];
      });
    }
    expect({
      "input shift+left": await select("input", "ARROW_LEFT"),
      "input shift+right": await select("input", "ARROW_RIGHT"),
      "input shift+home": await select("input", "HOME"),
      "textarea shift+left": await select("textarea", "ARROW_LEFT"),
    }).toEqual({
      "input shift+left": ["hr", "one two tee"],
      "input shift+right": ["re", "one two the"],
      "input shift+home": ["one two thr", "ee"],
      "textarea shift+left": ["hr", "one two tee"],
    });
  });
});
