import { describe, expect, test } from "bun:test";
import { filledCells } from "../../../src/tui/widgets/progress.ts";
import { ProgressBar } from "../../../src/tui/widgets/progress-bar.tsx";
import { mountPerTest, step, withLook } from "../render.ts";

const mount = mountPerTest();

describe("filledCells", () => {
  test("fills in proportion, at least one once any is done and not all until all are", () => {
    expect(filledCells(1, 3, 20)).toBe(7);
    expect(filledCells(0, 3, 20)).toBe(0);
    expect(filledCells(1, 1000, 20)).toBe(1);
    expect(filledCells(999, 1000, 20)).toBe(19);
    expect(filledCells(3, 3, 20)).toBe(20);
    expect(filledCells(0, 0, 20)).toBe(0);
    expect(filledCells(1, 2, 0)).toBe(0);
  });
});

test("draws the done part and the rest of the track in the bar's width", async () => {
  const setup = await mount(withLook(<ProgressBar done={1} total={4} width={8} />), {
    width: 12,
    height: 1,
  });
  const frame = await step(setup);
  expect(frame.split("\n")[0]).toBe("██░░░░░░    ");
});
