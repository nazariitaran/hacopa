import { describe, expect, test } from "bun:test";
import { useState } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import { rendererColours } from "../../../src/tui/theme.tsx";
import { type SectionGroup, SectionList } from "../../../src/tui/widgets/section-list.tsx";
import { DARK_LOOK, mountPerTest, step } from "../render.ts";
import { CURSOR, cellColours, inKit, lines, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const GROUPS: readonly SectionGroup[] = [
  {
    title: "Fruit",
    items: [
      { key: "apple", label: "Apple" },
      { key: "pear", label: "Pear", detail: "4" },
    ],
  },
  { title: "Nuts", items: [{ key: "hazel", label: "Hazel" }] },
];

interface Seen {
  cursors: string[];
  focusRequests: number;
}

function Under(props: { seen: Seen; focused: boolean }) {
  const [cursor, setCursor] = useState("apple");
  return (
    <box width={20} height={8} flexDirection="column">
      <SectionList
        groups={GROUPS}
        cursor={cursor}
        onCursorChange={(key) => {
          props.seen.cursors.push(key);
          setCursor(key);
        }}
        focused={props.focused}
        onFocusRequest={() => {
          props.seen.focusRequests++;
        }}
      />
    </box>
  );
}

async function mountSections(focused = true) {
  const seen: Seen = { cursors: [], focusRequests: 0 };
  const setup = await mount(inKit(<Under seen={seen} focused={focused} />), {
    height: 10,
    ...rendererColours(DARK_LOOK),
  });
  await step(setup);
  return { setup, seen };
}

describe("a section list", () => {
  test("draws each group's heading over its items, a blank row between groups", async () => {
    const { setup } = await mountSections();
    expect(lines(setup.captureCharFrame()).slice(0, 5)).toEqual([
      " Fruit",
      ` ${CURSOR} Apple`,
      "   Pear           4",
      "",
      " Nuts",
    ]);
  });

  test("up and down move over the items, never onto a heading, and stop at the ends", async () => {
    const { setup, seen } = await mountSections();
    for (let press = 0; press < 3; press++) {
      await step(setup, () => setup.mockInput.pressArrow("down"));
    }
    expect(seen.cursors).toEqual(["pear", "hazel"]);
    expect(lines(setup.captureCharFrame())[5]).toBe(` ${CURSOR} Hazel`);
    await step(setup, () => setup.mockInput.pressKey("HOME"));
    expect(seen.cursors.at(-1)).toBe("apple");
  });

  test("the row under the cursor is in the focus colour with focus, and keys do nothing without", async () => {
    const focused = await mountSections();
    const row = rowOf(focused.setup.captureCharFrame(), "Apple");
    const cells = cellColours(focused.setup.captureSpans(), row);
    expect(cells[3]?.fg).toBe(DARK.colours.focus);
    expect(cells[3]?.bg).toBe(DARK.colours.selection);

    const idle = await mountSections(false);
    await step(idle.setup, () => idle.setup.mockInput.pressArrow("down"));
    expect(idle.seen.cursors).toEqual([]);
    const still = cellColours(idle.setup.captureSpans(), row);
    expect(still[3]?.bg).toBe(DARK.colours.surface);
  });

  test("a click on an item moves the cursor there and asks for focus", async () => {
    const { setup, seen } = await mountSections(false);
    const row = rowOf(setup.captureCharFrame(), "Hazel");
    await step(setup, () => setup.mockMouse.click(4, row));
    expect(seen.cursors).toEqual(["hazel"]);
    expect(seen.focusRequests).toBeGreaterThan(0);
  });
});
