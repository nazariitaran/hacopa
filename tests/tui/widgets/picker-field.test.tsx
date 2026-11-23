import { describe, expect, test } from "bun:test";
import type { ReactiveMatcher } from "@opentui/keymap";
import { PickerField } from "../../../src/tui/widgets/picker-field.tsx";
import { mountPerTest, step } from "../render.ts";
import { columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const COVERED: ReactiveMatcher = { get: () => false, subscribe: () => () => {} };

interface Seen {
  opens: number;
  focusRequests: number;
}

async function mountPicker(
  options: { focused?: boolean; text?: string; active?: ReactiveMatcher } = {},
) {
  const seen: Seen = { opens: 0, focusRequests: 0 };
  const setup = await mount(
    inKit(
      <box flexDirection="column" width={20}>
        <PickerField
          text={options.text ?? "ana, ben"}
          onOpen={() => {
            seen.opens++;
          }}
          focused={options.focused ?? true}
          onFocusRequest={() => {
            seen.focusRequests++;
          }}
          {...(options.active === undefined ? {} : { active: options.active })}
        />
      </box>,
    ),
  );
  await step(setup);
  return { setup, seen };
}

describe("a picker field", () => {
  test("draws its text and the mark on one line, and takes focus", async () => {
    const { setup } = await mountPicker();
    expect(lines(setup.captureCharFrame())[0]).toBe("ana, ben           ▸");
    expect(setup.renderer.currentFocusedRenderable).not.toBeNull();
  });

  test("without focus it holds none", async () => {
    const { setup } = await mountPicker({ focused: false });
    expect(setup.renderer.currentFocusedRenderable).toBeNull();
  });

  test("enter and space open it", async () => {
    const { setup, seen } = await mountPicker();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressKey(" "));
    expect(seen.opens).toBe(2);
  });

  test("a click opens it and asks for focus", async () => {
    const { setup, seen } = await mountPicker({ focused: false });
    const frame = setup.captureCharFrame();
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "ana"), "ana"), rowOf(frame, "ana")),
    );
    expect(seen).toEqual({ opens: 1, focusRequests: 1 });
  });

  test("its keys do nothing without focus, or while `active` is false", async () => {
    for (const options of [{ focused: false }, { active: COVERED }]) {
      const { setup, seen } = await mountPicker(options);
      await step(setup, () => setup.mockInput.pressEnter());
      await step(setup, () => setup.mockInput.pressKey(" "));
      expect(seen.opens).toBe(0);
    }
  });

  test("long text is cut with an ellipsis before the mark", async () => {
    const { setup } = await mountPicker({ text: "#2 Draw the board, #3 Test the store" });
    expect(lines(setup.captureCharFrame())[0]).toBe("#2 Draw the board… ▸");
  });
});
