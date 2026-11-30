import { describe, expect, test } from "bun:test";
import { type Chip, Chips } from "../../../src/tui/widgets/chips.tsx";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest } from "../render.ts";
import { lines } from "./helpers.tsx";

const mount = mountPerTest();

/** `count` chips of six cells each: ` ○` and ` #n `. */
function chipsOf(count: number): Chip[] {
  return Array.from({ length: count }, (_, index) => ({
    key: index + 1,
    mark: "○",
    markColour: "",
    text: `#${index + 1}`,
  }));
}

/** The chips after a six-cell label, given `room` cells for the chips themselves. */
async function drawChips(count: number, room: number): Promise<string[]> {
  const { setup } = await mountApp(mount, {
    renderer: { width: 40, height: 6 },
    children: (
      <Chips
        label="Links"
        labelWidth={6}
        width={6 + room}
        chips={chipsOf(count)}
        cursor={undefined}
        onCursorChange={() => {}}
      />
    ),
  });
  return lines(setup.captureCharFrame()).slice(0, 2);
}

describe("chips", () => {
  test("a chip that exactly fills the rest of its row stays on it", async () => {
    expect(await drawChips(3, 18)).toEqual(["Links  ○ #1  ○ #2  ○ #3", ""]);
  });

  test("a chip one cell too wide for its row starts the next", async () => {
    expect(await drawChips(3, 17)).toEqual(["Links  ○ #1  ○ #2", "       ○ #3"]);
  });
});
