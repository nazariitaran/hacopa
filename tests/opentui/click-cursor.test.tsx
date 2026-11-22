import { expect, test } from "bun:test";
import type { TextareaRenderable } from "@opentui/core";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

const TEXT = "first line\nsecond line\nthird line";

function Field() {
  return (
    <box flexDirection="column">
      <text content="header" />
      <textarea focused initialValue={TEXT} height={3} />
    </box>
  );
}

async function clickAt(useMouse: boolean, x: number, y: number) {
  const setup = await mount(<Field />, { useMouse });
  const textarea = setup.renderer.currentFocusedEditor as TextareaRenderable;
  const before = { ...textarea.logicalCursor };
  await step(setup, () => setup.mockMouse.click(x, y));
  return { before, after: textarea.logicalCursor };
}

test("with useMouse on, a click places the textarea cursor at the clicked cell", async () => {
  const { before, after } = await clickAt(true, 3, 2);
  expect(before.row).toBe(0);
  expect(after.row).toBe(1);
  expect(after.col).toBe(3);
});

test("with useMouse on, a click past the end of a line puts the cursor at the line end", async () => {
  const { after } = await clickAt(true, 30, 3);
  expect(after.row).toBe(2);
  expect(after.col).toBe("third line".length);
});

test("with useMouse off, a click leaves the cursor where it was", async () => {
  const { before, after } = await clickAt(false, 3, 2);
  expect(after.row).toBe(before.row);
  expect(after.col).toBe(before.col);
});
