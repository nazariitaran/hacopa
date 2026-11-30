import { describe, expect, test } from "bun:test";
import { DARK } from "../../../src/core/themes/dark.ts";
import { Button } from "../../../src/tui/widgets/button.tsx";
import { mountPerTest, step } from "../render.ts";
import { cellColours, columnOf, inKit, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

async function mountButton(focused = true) {
  const seen = { presses: 0, focusRequests: 0 };
  const setup = await mount(
    inKit(
      <box flexDirection="row">
        <Button
          label="Save"
          onPress={() => {
            seen.presses++;
          }}
          focused={focused}
          onFocusRequest={() => {
            seen.focusRequests++;
          }}
        />
      </box>,
    ),
  );
  await step(setup);
  return { setup, seen };
}

describe("a button", () => {
  test("draws its label between brackets", async () => {
    const { setup } = await mountButton();
    expect(lineWith(setup.captureCharFrame(), "Save")).toBe("[ Save ]");
  });

  test("is drawn on the selection colour with focus, and on the surface without", async () => {
    for (const [focused, background] of [
      [true, DARK.colours.selection],
      [false, DARK.colours.surface],
    ] as const) {
      const { setup } = await mountButton(focused);
      const row = rowOf(setup.captureCharFrame(), "Save");
      const cells = cellColours(setup.captureSpans(), row).slice(0, "[ Save ]".length);
      expect(cells.map((cell) => cell.bg)).toEqual(Array(cells.length).fill(background));
    }
  });

  test("enter and space press it", async () => {
    const { setup, seen } = await mountButton();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressKey(" "));
    expect(seen.presses).toBe(2);
  });

  test("a click presses it and asks for focus", async () => {
    const { setup, seen } = await mountButton(false);
    const frame = setup.captureCharFrame();
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "Save"), "Save"), rowOf(frame, "Save")),
    );
    expect(seen).toEqual({ presses: 1, focusRequests: 1 });
  });

  test("without focus, its keys do nothing", async () => {
    const { setup, seen } = await mountButton(false);
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.presses).toBe(0);
  });
});
