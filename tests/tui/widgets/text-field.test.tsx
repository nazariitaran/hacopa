import { describe, expect, test } from "bun:test";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useState } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import {
  editorColours,
  fieldColours,
  TextArea,
  TextField,
} from "../../../src/tui/widgets/text-field.tsx";
import { mountApp } from "../commands/harness.tsx";
import { settle } from "../editing/fields.tsx";
import { mountPerTest, step } from "../render.ts";
import { cellColours, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

interface Seen {
  values: string[];
  submits: number;
  focusRequests: number;
}

let setOutside: (value: string) => void = () => {};

function FieldUnderTest(props: {
  kind: "input" | "textarea";
  seen: Seen;
  focused: boolean;
  active?: ReactiveMatcher;
}) {
  const { kind, seen } = props;
  const [value, setValue] = useState("");
  setOutside = setValue;
  const common = {
    value,
    onChange: (next: string) => {
      seen.values.push(next);
      setValue(next);
    },
    focused: props.focused,
    onFocusRequest: () => {
      seen.focusRequests++;
    },
    placeholder: "Type here",
    ...(props.active === undefined ? {} : { active: props.active }),
  };
  return (
    <box flexDirection="column" width={30}>
      {kind === "input" ? (
        <TextField
          {...common}
          onSubmit={() => {
            seen.submits++;
          }}
        />
      ) : (
        <TextArea {...common} height={3} />
      )}
      <box height={1} />
    </box>
  );
}

async function mountField(kind: "input" | "textarea", focused = true, active?: ReactiveMatcher) {
  const seen: Seen = { values: [], submits: 0, focusRequests: 0 };
  const harness = await mountApp(mount, {
    children: (
      <FieldUnderTest
        kind={kind}
        seen={seen}
        focused={focused}
        {...(active === undefined ? {} : { active })}
      />
    ),
  });
  await step(harness.setup);
  return { ...harness, seen };
}

describe("a text field", () => {
  test("shows its placeholder while empty, and what is typed after", async () => {
    const { setup, seen } = await mountField("input");
    expect(setup.captureCharFrame()).toContain("Type here");
    const frame = await step(setup, () => setup.mockInput.typeText("q n?"));
    expect(lineWith(frame, "q n?")).toStartWith("┃q n?");
    expect(seen.values.at(-1)).toBe("q n?");
  });

  test("enter submits", async () => {
    const { setup, seen } = await mountField("input");
    await step(setup, () => setup.mockInput.typeText("ab"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.submits).toBe(1);
    expect(seen.values.at(-1)).toBe("ab");
  });

  test("keeps typing at the cursor after its value comes back from the caller", async () => {
    const { setup, seen } = await mountField("input");
    await step(setup, () => setup.mockInput.typeText("ac"));
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.typeText("b"));
    expect(seen.values.at(-1)).toBe("abc");
  });

  test("a click asks for focus", async () => {
    const { setup, seen } = await mountField("input", false);
    const frame = setup.captureCharFrame();
    await step(setup, () => setup.mockMouse.click(3, rowOf(frame, "Type here")));
    expect(seen.focusRequests).toBe(1);
    expect(setup.renderer.currentFocusedEditor).toBeNull();
  });
});

describe("a text area", () => {
  test("keeps line breaks, and tells the caller each change", async () => {
    const { setup, seen } = await mountField("textarea");
    await step(setup, () => setup.mockInput.typeText("one"));
    await step(setup, () => setup.mockInput.pressEnter());
    const frame = await step(setup, () => setup.mockInput.typeText("two"));
    expect(seen.values.at(-1)).toBe("one\ntwo");
    expect(rowOf(frame, "two")).toBe(rowOf(frame, "one") + 1);
  });

  test("shows a value the caller sets", async () => {
    const { setup } = await mountField("textarea");
    const frame = await step(setup, () => setOutside("from outside"));
    expect(frame).toContain("from outside");
  });

  test("a click asks for focus", async () => {
    const { setup, seen } = await mountField("textarea", false);
    const frame = setup.captureCharFrame();
    await step(setup, () => setup.mockMouse.click(3, rowOf(frame, "Type here")));
    expect(seen.focusRequests).toBe(1);
  });
});

const COVERED: ReactiveMatcher = { get: () => false, subscribe: () => () => {} };

describe("both fields", () => {
  for (const kind of ["input", "textarea"] as const) {
    test(`an unfocused ${kind} takes no typed keys`, async () => {
      const { setup, seen } = await mountField(kind, false);
      await step(setup, () => setup.mockInput.typeText("ab"));
      expect(seen.values).toEqual([]);
    });

    test(`a ${kind} on a covered screen pastes nothing`, async () => {
      const covered = await mountField(kind, true, COVERED);
      covered.clipboard.setHostText("pasted");
      await settle(covered.setup);
      await step(covered.setup, () => covered.setup.mockInput.pressKey("v", { ctrl: true }));
      await settle(covered.setup);
      expect(covered.clipboard.hostReads()).toBe(0);
      expect(covered.seen.values).toEqual([]);

      const shown = await mountField(kind, true);
      shown.clipboard.setHostText("pasted");
      await step(shown.setup, () => shown.setup.mockInput.pressKey("v", { ctrl: true }));
      await settle(shown.setup);
      expect(shown.seen.values.at(-1)).toBe("pasted");
    });
  }

  test("a click in a focused text area puts the cursor at the clicked cell", async () => {
    const { setup, seen } = await mountField("textarea");
    const frame = await step(setup, () => setOutside("one two\nthree four"));
    // Column 0 is the field's left edge bar; column 4 is the fourth cell of "three".
    await step(setup, () => setup.mockMouse.click(4, rowOf(frame, "three")));
    await step(setup, () => setup.mockInput.typeText("X"));
    expect(seen.values.at(-1)).toBe("one two\nthrXee four");
  });

  for (const kind of ["input", "textarea"] as const) {
    test(`a focused ${kind} differs from an unfocused one by both its left edge and its background`, async () => {
      const unfocused = await mountField(kind, false);
      const unfocusedRow = rowOf(unfocused.setup.captureCharFrame(), "Type here");
      const unfocusedCells = cellColours(unfocused.setup.captureSpans(), unfocusedRow);
      expect(lineWith(unfocused.setup.captureCharFrame(), "Type here")).toStartWith("│Type here");
      expect(unfocusedCells[0]?.fg).toBe(HACOPA.colours.fieldBorder);
      expect(unfocusedCells[1]?.bg).toBe(HACOPA.colours.surface);

      const focused = await mountField(kind, true);
      const focusedRow = rowOf(focused.setup.captureCharFrame(), "Type here");
      const focusedCells = cellColours(focused.setup.captureSpans(), focusedRow);
      expect(lineWith(focused.setup.captureCharFrame(), "Type here")).toStartWith("┃Type here");
      expect(focusedCells[0]?.fg).toBe(HACOPA.colours.focus);
      expect(focusedCells[1]?.bg).toBe(HACOPA.colours.selection);
    });

    test(`a click on the left edge bar of an unfocused ${kind} asks for focus once`, async () => {
      const { setup, seen } = await mountField(kind, false);
      const frame = setup.captureCharFrame();
      await step(setup, () => setup.mockMouse.click(0, rowOf(frame, "Type here")));
      expect(seen.focusRequests).toBe(1);
    });
  }

  test("fieldColours uses selection on focus with caret text selection, while editorColours keeps surface", () => {
    expect(fieldColours(DARK.colours)).toMatchObject({
      backgroundColor: DARK.colours.surface,
      focusedBackgroundColor: DARK.colours.selection,
      selectionBg: DARK.colours.caret,
      selectionFg: DARK.colours.background,
    });
    expect(editorColours(DARK.colours)).toMatchObject({
      backgroundColor: DARK.colours.surface,
      focusedBackgroundColor: DARK.colours.surface,
      selectionBg: DARK.colours.selection,
      selectionFg: DARK.colours.text,
    });
  });
});
