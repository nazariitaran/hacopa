import { describe, expect, test } from "bun:test";
import { act, useState } from "react";
import { List } from "../../../src/tui/widgets/list.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { Tree, type TreeNode } from "../../../src/tui/widgets/tree.tsx";
import { mountPerTest, step } from "../render.ts";
import { charAt, columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const ITEMS = Array.from({ length: 30 }, (_, i) => `item ${String(i).padStart(2, "0")}`);

interface Controls {
  setItems(items: readonly string[]): void;
  setHeight(height: number): void;
}

let controls: Controls = { setItems() {}, setHeight() {} };

/** A list whose items and height change from the test; it takes or ignores cursor changes. */
function Changing({ seen, takes }: { seen: RowKey[]; takes: boolean }) {
  const [items, setItems] = useState<readonly string[]>(ITEMS);
  const [height, setHeight] = useState(8);
  const [cursor, setCursor] = useState<RowKey | undefined>(undefined);
  controls = { setItems, setHeight };
  return (
    <box height={height} flexDirection="column">
      <List
        items={items}
        itemKey={(item) => item}
        cursor={cursor}
        onCursorChange={(key) => {
          seen.push(key);
          if (takes) setCursor(key);
        }}
        focused
      />
    </box>
  );
}

async function mountChanging(takes = true) {
  const seen: RowKey[] = [];
  const setup = await mount(inKit(<Changing seen={seen} takes={takes} />), {
    width: 30,
    height: 24,
  });
  await step(setup);
  return { setup, seen };
}

/** A change whose layout sets the widget's state runs that layout in act, then draws. */
async function change(setup: Awaited<ReturnType<typeof mountChanging>>["setup"], run: () => void) {
  await act(async () => run());
  await act(async () => setup.renderOnce());
  return step(setup);
}

async function wheel(setup: Awaited<ReturnType<typeof mountChanging>>["setup"], times: number) {
  for (let i = 0; i < times; i++) await step(setup, () => setup.mockMouse.scroll(4, 2, "down"));
}

describe("scrolling", () => {
  test("rows that come back after a filter leave the first row shown where it was", async () => {
    const { setup } = await mountChanging();
    await wheel(setup, 30);
    expect(lines(setup.captureCharFrame())[0]).toContain("item 22");
    let frame = await change(setup, () => controls.setItems(ITEMS.slice(0, 10)));
    expect(lines(frame)[0]).toContain("item 02");
    expect(lines(frame)[7]).toContain("item 09");
    frame = await change(setup, () => controls.setItems(ITEMS.slice(0, 5)));
    expect(lines(frame)[0]).toContain("item 00");
    frame = await change(setup, () => controls.setItems(ITEMS));
    expect(lines(frame)[0]).toContain("item 00");
  });

  test("a viewport that grows leaves no blank rows below the last one", async () => {
    const { setup } = await mountChanging();
    await wheel(setup, 30);
    const frame = await change(setup, () => controls.setHeight(20));
    expect(lines(frame)[0]).toContain("item 10");
    expect(lines(frame)[19]).toContain("item 29");
  });
});

describe("the cursor", () => {
  test("stays where the caller has it when the caller ignores a change", async () => {
    const { setup, seen } = await mountChanging(false);
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressKey("END"));
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(seen).toEqual(["item 01", "item 01", "item 29"]);
    expect(lineWith(setup.captureCharFrame(), "item 00")).toStartWith("› item 00");
  });

  test("keeps its place when the row under it is removed", async () => {
    const { setup, seen } = await mountChanging();
    for (let i = 0; i < 3; i++) await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen.at(-1)).toBe("item 03");
    const frame = await change(setup, () =>
      controls.setItems(ITEMS.filter((item) => item !== "item 03")),
    );
    expect(lineWith(frame, "item 04")).toStartWith("› item 04");
    expect(rowOf(frame, "item 04")).toBe(3);
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen.at(-1)).toBe("item 05");
  });
});

const WIDE = [
  "日本語のとても長いタイトルです",
  "👩‍💻".repeat(14),
  "café au lait",
  "café au lait",
  "plain",
];

/** The scrollbar is the last column of the widget, 30 cells wide: its thumb on top, its track below. */
function expectScrollbar(rows: readonly string[]): void {
  const column = rows.map((row) => charAt(row, 29));
  expect(column[0]).toMatch(/^[█▀▄]$/);
  for (const cell of column) expect(cell).toMatch(/^[█▀▄ ]$/);
  expect(column.at(-1)).toBe(" ");
}

describe("wide characters", () => {
  test("in a list, a trailing column and the scrollbar stay in their columns", async () => {
    const items = [...WIDE, ...ITEMS];
    const setup = await mount(
      inKit(
        <box height={6} width={30}>
          <List
            items={items}
            itemKey={(item) => item}
            renderItem={(item) => (
              <>
                <Line grow>{item}</Line>
                <Line width={4} align="right">
                  {String(items.indexOf(item))}
                </Line>
              </>
            )}
            cursor={undefined}
            onCursorChange={() => {}}
            focused
          />
        </box>,
      ),
    );
    const rows = setup.captureCharFrame().split("\n").slice(0, 5);
    rows.forEach((row, index) => {
      expect(columnOf(row, String(index), 20)).toBe(28 - String(index).length);
      expect(charAt(row, 28)).toBe(" ");
      expect(charAt(row, 30)).toBe(" ");
    });
    expect(rows[0]).toContain("…");
    expect(rows[1]).toContain("…");
    expectScrollbar(rows);
  });

  test("in a tree, indented labels and the scrollbar stay in their columns", async () => {
    const nodes: TreeNode[] = [
      { key: "root", depth: 0, label: WIDE[0] ?? "" },
      ...WIDE.map((label, i) => ({ key: `c${i}`, depth: 1, label })),
      ...WIDE.map((label, i) => ({ key: `d${i}`, depth: 2, label })),
      ...ITEMS.map((label) => ({ key: label, depth: 0, label })),
    ];
    const setup = await mount(
      inKit(
        <box height={6} width={30}>
          <Tree
            nodes={nodes}
            open={new Set(["root", "c4"])}
            onOpenChange={() => {}}
            cursor={undefined}
            onCursorChange={() => {}}
            focused
          />
        </box>,
      ),
    );
    const rows = setup.captureCharFrame().split("\n").slice(0, 6);
    expect(columnOf(rows[0] ?? "", "日本語")).toBe(4);
    expect(columnOf(rows[1] ?? "", "日本語")).toBe(6);
    expect(columnOf(rows[2] ?? "", "👩‍💻")).toBe(6);
    expect(columnOf(rows[3] ?? "", "café")).toBe(6);
    for (const row of rows) expect(charAt(row, 30)).toBe(" ");
    expect(rows[0]).toContain("…");
    expect(rows[2]).toContain("…");
    expectScrollbar(rows);
  });
});
