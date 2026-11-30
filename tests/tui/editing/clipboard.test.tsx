import { describe, expect, test } from "bun:test";
import type { TextareaRenderable } from "@opentui/core";
import { useState } from "react";
import {
  COPY_FAILED_NOTICE,
  PASTE_FAILED_NOTICE,
  PASTE_REMOTE_NOTICE,
} from "../../../src/tui/editing/clipboard-keys.ts";
import { useTextField } from "../../../src/tui/editing/field.tsx";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { type MemoryClipboard, memoryClipboard, mountPerTest, step } from "../render.ts";
import { mountField, settle } from "./fields.tsx";

const mount = mountPerTest();

const PAGE_TEXT = "copy this text";

// Either family on a Mac, where `mod+` is the command key.
const ON_MAC = { host: { platform: "macos", super: "supported" } } as const;

/** Where the text starts in the frame. */
function find(frame: string, text: string): { x: number; y: number } {
  const lines = frame.split("\n");
  const y = lines.findIndex((line) => line.includes(text));
  if (y === -1) throw new Error(`"${text}" is not in the frame`);
  return { x: lines[y]?.indexOf(text) ?? 0, y };
}

function failingClipboard(): MemoryClipboard {
  return memoryClipboard({ failing: true });
}

/** Two inputs; `control.focus()` moves the focus from one to the other. */
function Switch({ control }: { control: { focus?: (index: 0 | 1) => void } }) {
  const [focus, setFocus] = useState<0 | 1>(0);
  control.focus = setFocus;
  const first = useTextField("input");
  const second = useTextField("input");
  return (
    <box flexDirection="column">
      <input ref={first.ref} keyBindings={first.keyBindings} focused={focus === 0} value="first" />
      <input
        ref={second.ref}
        keyBindings={second.keyBindings}
        focused={focus === 1}
        value="second"
      />
    </box>
  );
}

describe("the clipboard keys of a field are the same in either editing family", () => {
  for (const family of ["mac", "pc"] as const) {
    test(`${family}: ctrl+c copies, ctrl+x cuts and ctrl+v pastes`, async () => {
      const { setup, editor, clipboard } = await mountField(mount, family, "input");
      await step(setup, () => editor().setSelection(0, 3));
      await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
      await settle(setup);
      expect(clipboard.hostText()).toBe("one");
      await step(setup, () => editor().setSelection(3, 7));
      await step(setup, () => setup.mockInput.pressKey("x", { ctrl: true }));
      await settle(setup);
      expect([clipboard.hostText(), editor().plainText]).toEqual([" two", "one three"]);
      await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
      await settle(setup);
      expect(editor().plainText).toBe("one two three");
    });
  }
});

// The keys do not depend on the family, which the tests above check, so these run in one.
describe("in a focused field", () => {
  test("ctrl+c copies the field's selection", async () => {
    const { setup, editor, clipboard, ran } = await mountField(mount, "mac", "input");
    await step(setup, () => editor().setSelection(0, 7));
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
    await settle(setup);
    expect(clipboard.hostText()).toBe("one two");
    expect(editor().plainText).toBe("one two three");
    expect(ran).toEqual([]);
  });

  test("on macOS, super+c copies too, where the terminal reports it", async () => {
    const { setup, editor, clipboard } = await mountField(mount, "mac", "textarea", ON_MAC);
    await step(setup, () => editor().setSelection(8, 13));
    await step(setup, () => setup.mockInput.pressKey("c", { super: true }));
    await settle(setup);
    expect(clipboard.hostText()).toBe("three");
  });

  test("ctrl+x cuts the selection, and on macOS super+x too", async () => {
    const { setup, editor, clipboard } = await mountField(mount, "mac", "input", ON_MAC);
    await step(setup, () => editor().setSelection(0, 4));
    await step(setup, () => setup.mockInput.pressKey("x", { ctrl: true }));
    await settle(setup);
    expect([clipboard.hostText(), editor().plainText]).toEqual(["one ", "two three"]);
    await step(setup, () => editor().setSelection(0, 4));
    await step(setup, () => setup.mockInput.pressKey("x", { super: true }));
    await settle(setup);
    expect([clipboard.hostText(), editor().plainText]).toEqual(["two ", "three"]);
  });

  test("ctrl+v pastes into an input through its own paste handling, dropping newlines", async () => {
    const { setup, editor, clipboard } = await mountField(mount, "mac", "input");
    clipboard.setHostText("A\nB\r\nC");
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await settle(setup);
    expect(editor().plainText).toBe("one two threeABC");
  });

  test("ctrl+v pastes into a textarea and keeps the newlines", async () => {
    const { setup, editor, clipboard } = await mountField(mount, "mac", "textarea");
    clipboard.setHostText("A\nB");
    await step(setup, () => {
      editor().cursorOffset = 0;
    });
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await settle(setup);
    expect(editor().plainText).toBe("A\nBone two\nthree four");
  });

  test("a cut with nothing selected leaves the clipboard and the text", async () => {
    const { setup, editor, clipboard } = await mountField(mount, "mac", "input");
    clipboard.setHostText("kept");
    await step(setup, () => editor().setSelection(4, 4));
    await step(setup, () => setup.mockInput.pressKey("x", { ctrl: true }));
    await settle(setup);
    expect([clipboard.hostText(), editor().plainText]).toEqual(["kept", "one two three"]);
  });

  test("a paste from an empty clipboard changes nothing and shows no notice", async () => {
    const { setup, editor, app, clipboard } = await mountField(mount, "mac", "textarea");
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await settle(setup);
    expect(clipboard.hostReads()).toBe(1);
    expect([editor().plainText, app.getState().notice]).toEqual(["one two\nthree four", null]);
  });

  test("a paste replaces the selection", async () => {
    const { setup, editor, clipboard } = await mountField(mount, "mac", "input");
    clipboard.setHostText("1");
    await step(setup, () => editor().setSelection(4, 7));
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await settle(setup);
    expect(editor().plainText).toBe("one 1 three");
  });
});

function Draft() {
  const [value, setValue] = useState("");
  const field = useTextField("input");
  return (
    <box flexDirection="column">
      <input
        ref={field.ref}
        keyBindings={field.keyBindings}
        focused
        value={value}
        onInput={setValue}
      />
      <text content={`draft=${value}`} />
    </box>
  );
}

function Two({ focus }: { focus: 0 | 1 }) {
  const first = useTextField("input");
  const second = useTextField("input");
  return (
    <box flexDirection="column">
      <input ref={first.ref} keyBindings={first.keyBindings} focused={focus === 0} value="first" />
      <input
        ref={second.ref}
        keyBindings={second.keyBindings}
        focused={focus === 1}
        value="second"
      />
    </box>
  );
}

function Notes() {
  const field = useTextField("textarea");
  return (
    <textarea
      ref={field.ref}
      keyBindings={field.keyBindings}
      focused
      initialValue={"first line\nsecond line"}
      width={30}
      height={2}
    />
  );
}

describe("ctrl+c in a field", () => {
  test("with unsaved text and no selection, does not quit and keeps the text", async () => {
    const { setup, ran, clipboard } = await mountApp(mount, { children: <Draft /> });
    await step(setup, () => {
      for (const letter of "draft") setup.mockInput.pressKey(letter);
    });
    const frame = await step(setup, () => setup.mockInput.pressCtrlC());
    await settle(setup);
    expect(frame).toContain("draft=draft");
    expect(ran).toEqual([]);
    expect(clipboard.hostText()).toBeNull();
  });

  test("shows copy, cut and paste in the footer while the field has focus", async () => {
    const { setup } = await mountApp(mount, {
      children: <Draft />,
      renderer: { width: 60, height: 10 },
    });
    expect(footerOf(await step(setup))).toBe("ctrl+c Copy  ctrl+x Cut  ctrl+v Paste");
  });
});

describe("two fields", () => {
  test("the keys act on the focused one, with no keymap warning", async () => {
    const warnings: unknown[] = [];
    const warn = console.warn;
    console.warn = (...args: unknown[]) => void warnings.push(args);
    try {
      const { setup, clipboard } = await mountApp(mount, { children: <Two focus={1} /> });
      const field = setup.renderer.currentFocusedEditor;
      await step(setup, () => field?.selectAll());
      await step(setup, () => setup.mockInput.pressKey("x", { ctrl: true }));
      await settle(setup);
      expect([clipboard.hostText(), field?.plainText]).toEqual(["second", ""]);
      await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
      await settle(setup);
      expect(field?.plainText).toBe("second");
    } finally {
      console.warn = warn;
    }
    expect(warnings).toEqual([]);
  });
});

describe("a paste whose read ends after the focus moved", () => {
  test("goes into neither field", async () => {
    const control: { focus?: (index: 0 | 1) => void } = {};
    const { setup, clipboard } = await mountApp(mount, { children: <Switch control={control} /> });
    const first = setup.renderer.currentFocusedEditor;
    clipboard.setHostText("pasted");
    const release = clipboard.holdReads();
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await step(setup, () => control.focus?.(1));
    const second = setup.renderer.currentFocusedEditor;
    expect(second).not.toBe(first);
    release();
    await settle(setup);
    expect([first?.plainText, second?.plainText]).toEqual(["first", "second"]);
  });
});

describe("on a remote session", () => {
  test("a paste does not read the host clipboard and shows how to paste", async () => {
    const clipboard = memoryClipboard({ remote: true });
    clipboard.setHostText("the server's clipboard");
    const { setup, editor, app } = await mountField(mount, "pc", "input", { clipboard });
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await settle(setup);
    expect(clipboard.hostReads()).toBe(0);
    expect(editor().plainText).toBe("one two three");
    expect(app.getState().notice).toBe(PASTE_REMOTE_NOTICE);
  });

  test("a copy goes to the terminal, not the host", async () => {
    const clipboard = memoryClipboard({ remote: true });
    const { setup, editor } = await mountField(mount, "pc", "input", { clipboard });
    await step(setup, () => editor().setSelection(0, 3));
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
    await settle(setup);
    expect([clipboard.terminalWrites, clipboard.hostText()]).toEqual([["one"], null]);
  });
});

describe("a failed copy or paste", () => {
  test("shows a notice", async () => {
    const { setup, editor, app } = await mountField(mount, "pc", "input", {
      clipboard: failingClipboard(),
    });
    await step(setup, () => editor().setSelection(0, 3));
    await step(setup, () => setup.mockInput.pressKey("c", { ctrl: true }));
    await settle(setup);
    expect(app.getState().notice).toBe(COPY_FAILED_NOTICE);
    await step(setup, () => setup.mockInput.pressKey("v", { ctrl: true }));
    await settle(setup);
    expect(app.getState().notice).toBe(PASTE_FAILED_NOTICE);
  });
});

describe("a mouse selection on a page", () => {
  async function withPageText(clipboard?: MemoryClipboard) {
    const harness = await mountApp(mount, {
      children: <text content={PAGE_TEXT} />,
      ...(clipboard === undefined ? {} : { clipboard }),
    });
    const { x, y } = find(await step(harness.setup), PAGE_TEXT);
    return { ...harness, x, y };
  }

  test("is copied when the mouse is released", async () => {
    const { setup, clipboard, x, y } = await withPageText();
    await step(setup, () => setup.mockMouse.drag(x, y, x + 8, y));
    await settle(setup);
    expect(clipboard.hostText()).toBe("copy this");
  });

  test("ctrl+c then copies it again and does not quit; with no selection ctrl+c quits", async () => {
    const { setup, clipboard, ran, x, y } = await withPageText();
    await step(setup, () => setup.mockMouse.drag(x, y, x + 3, y));
    await settle(setup);
    clipboard.setHostText("something else");
    await step(setup, () => setup.mockInput.pressCtrlC());
    await settle(setup);
    expect([clipboard.hostText(), ran]).toEqual(["copy", []]);

    await step(setup, () => setup.renderer.clearSelection());
    await step(setup, () => setup.mockInput.pressCtrlC());
    expect(ran).toEqual(["quit"]);
  });

  test("shows ctrl+c Copy in the footer while there is one, and not after it is cleared", async () => {
    const { setup, x, y } = await withPageText();
    expect(footerOf(await step(setup))).not.toContain("Copy");
    await step(setup, () => setup.mockMouse.drag(x, y, x + 3, y));
    expect(footerOf(await settle(setup))).toStartWith("ctrl+c Copy  ");
    await step(setup, () => setup.mockMouse.click(x + 10, y));
    await settle(setup);
    expect(setup.renderer.getSelection()?.getSelectedText() ?? "").toBe("");
    expect(footerOf(await settle(setup))).not.toContain("Copy");

    await step(setup, () => setup.mockMouse.drag(x, y, x + 3, y));
    expect(footerOf(await settle(setup))).toStartWith("ctrl+c Copy  ");
    await step(setup, () => setup.renderer.clearSelection());
    expect(footerOf(await settle(setup))).not.toContain("Copy");
  });

  test("a failed copy shows a notice", async () => {
    const { setup, app, x, y } = await withPageText(failingClipboard());
    await step(setup, () => setup.mockMouse.drag(x, y, x + 3, y));
    await settle(setup);
    expect(app.getState().notice).toBe(COPY_FAILED_NOTICE);
  });
});

describe("a click in a textarea", () => {
  test("places the cursor at the clicked cell", async () => {
    const { setup } = await mountApp(mount, { children: <Notes /> });
    const { x, y } = find(await step(setup), "second line");
    await step(setup, () => setup.mockMouse.click(x + 3, y));
    const textarea = setup.renderer.currentFocusedEditor as TextareaRenderable;
    expect(textarea.logicalCursor).toMatchObject({ row: 1, col: 3 });
  });
});
