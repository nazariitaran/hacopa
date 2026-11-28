import { describe, expect, test } from "bun:test";
import { useState } from "react";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { Tree, type TreeNode, treeRows } from "../../../src/tui/widgets/tree.tsx";
import { mountPerTest, step } from "../render.ts";
import { columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const PAGE_UP = "\x1b[5~";
const PAGE_DOWN = "\x1b[6~";

/** Twelve groups of three children; the first child of each has one of its own. */
const NODES: TreeNode[] = Array.from({ length: 12 }, (_, g) => [
  { key: `g${g}`, depth: 0, label: `group ${g}` },
  { key: `g${g}.0`, depth: 1, label: `child ${g}.0` },
  { key: `g${g}.0.0`, depth: 2, label: `leaf ${g}.0.0` },
  { key: `g${g}.1`, depth: 1, label: `child ${g}.1` },
  { key: `g${g}.2`, depth: 1, label: `child ${g}.2` },
]).flat();

interface Seen {
  cursor: RowKey | undefined;
  open: Set<RowKey>;
  focusRequests: number;
}

function TreeUnderTest(props: { nodes?: readonly TreeNode[]; seen: Seen; focused?: boolean }) {
  const { seen } = props;
  const [cursor, setCursor] = useState<RowKey | undefined>(seen.cursor);
  const [open, setOpen] = useState<ReadonlySet<RowKey>>(new Set(seen.open));
  return (
    <box height={8} flexDirection="column">
      <Tree
        nodes={props.nodes ?? NODES}
        open={open}
        onOpenChange={(key, isOpen) => {
          const next = new Set(open);
          if (isOpen) next.add(key);
          else next.delete(key);
          seen.open = next;
          setOpen(next);
        }}
        cursor={cursor}
        onCursorChange={(key) => {
          seen.cursor = key;
          setCursor(key);
        }}
        focused={props.focused ?? true}
        onFocusRequest={() => {
          seen.focusRequests++;
        }}
      />
    </box>
  );
}

async function mountTree(
  props: Omit<Parameters<typeof TreeUnderTest>[0], "seen"> = {},
  seen: Partial<Seen> = {},
) {
  const state: Seen = { cursor: undefined, open: new Set(), focusRequests: 0, ...seen };
  const setup = await mount(inKit(<TreeUnderTest seen={state} {...props} />), { height: 12 });
  await step(setup);
  return { setup, seen: state };
}

describe("tree rows", () => {
  test("hide the children of a closed node and know each row's parent", () => {
    const rows = treeRows(NODES.slice(0, 10), new Set(["g0", "g0.0", "g1"]));
    expect(rows.map((row) => [row.node.key, row.hasChildren, row.isOpen, row.parent])).toEqual([
      ["g0", true, true, -1],
      ["g0.0", true, true, 0],
      ["g0.0.0", false, false, 1],
      ["g0.1", false, false, 0],
      ["g0.2", false, false, 0],
      ["g1", true, true, -1],
      ["g1.0", true, false, 5],
      ["g1.1", false, false, 5],
      ["g1.2", false, false, 5],
    ]);
  });
});

describe("a tree", () => {
  test("draws the open nodes indented under their parents, with their marks", async () => {
    const { setup } = await mountTree({}, { open: new Set(["g0"]) });
    const frame = setup.captureCharFrame();
    expect(lineWith(frame, "group 0")).toStartWith("› ▾ group 0");
    expect(lineWith(frame, "child 0.0")).toStartWith("    ▸ child 0.0");
    expect(lineWith(frame, "child 0.1")).toStartWith("      child 0.1");
    expect(frame).not.toContain("leaf 0.0.0");
    expect(lineWith(frame, "group 1")).toStartWith("  ▸ group 1");
  });

  test("up, down, page up and down, home and end move the cursor", async () => {
    const { setup, seen } = await mountTree();
    const press = (key: string) => step(setup, () => setup.mockInput.pressKey(key));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen.cursor).toBe("g1");
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(seen.cursor).toBe("g0");
    await press(PAGE_DOWN);
    expect(seen.cursor).toBe("g8");
    expect(rowOf(setup.captureCharFrame(), "group 8")).toBe(7);
    await press(PAGE_UP);
    expect(seen.cursor).toBe("g0");
    await press("END");
    expect(seen.cursor).toBe("g11");
    await press("HOME");
    expect(seen.cursor).toBe("g0");
  });

  test("right opens a node, then moves to its first child; left closes it, then moves to the parent", async () => {
    const { setup, seen } = await mountTree();
    const right = () => step(setup, () => setup.mockInput.pressArrow("right"));
    const left = () => step(setup, () => setup.mockInput.pressArrow("left"));
    await right();
    expect([...seen.open]).toEqual(["g0"]);
    expect(setup.captureCharFrame()).toContain("child 0.0");
    await right();
    expect(seen.cursor).toBe("g0.0");
    await right();
    expect([...seen.open]).toEqual(["g0", "g0.0"]);
    expect(setup.captureCharFrame()).toContain("leaf 0.0.0");
    await right();
    expect(seen.cursor).toBe("g0.0.0");
    await right();
    expect(seen.cursor).toBe("g0.0.0");
    await left();
    expect(seen.cursor).toBe("g0.0");
    await left();
    expect([...seen.open]).toEqual(["g0"]);
    expect(setup.captureCharFrame()).not.toContain("leaf 0.0.0");
    await left();
    expect(seen.cursor).toBe("g0");
    await left();
    expect([...seen.open]).toEqual([]);
    expect(setup.captureCharFrame()).not.toContain("child 0.0");
  });

  test("a click on a row moves the cursor; a click on a mark opens and closes it", async () => {
    const { setup, seen } = await mountTree({ focused: false });
    await step(setup, () => setup.mockMouse.click(10, 2));
    expect(seen.cursor).toBe("g2");
    expect(seen.focusRequests).toBe(1);
    expect(seen.open.size).toBe(0);
    const line = lineWith(setup.captureCharFrame(), "group 1");
    await step(setup, () => setup.mockMouse.click(columnOf(line, "▸"), 1));
    expect([...seen.open]).toEqual(["g1"]);
    expect(seen.cursor).toBe("g1");
    expect(seen.focusRequests).toBe(2);
    expect(setup.captureCharFrame()).toContain("child 1.0");
    await step(setup, () => setup.mockMouse.click(columnOf(line, "▸"), 1));
    expect([...seen.open]).toEqual([]);
  });

  test("the wheel scrolls the rows and leaves the cursor", async () => {
    const { setup, seen } = await mountTree();
    let frame = await step(setup, () => setup.mockMouse.scroll(10, 3, "down"));
    expect(rowOf(frame, "group 1")).toBe(0);
    expect(seen.cursor).toBeUndefined();
    frame = await step(setup, () => setup.mockMouse.scroll(10, 3, "up"));
    expect(rowOf(frame, "group 0")).toBe(0);
  });

  test("the mouse over a cut label shows it in full over what is beside the tree, and leaving hides it", async () => {
    const nodes: TreeNode[] = [
      { key: "a", depth: 0, label: "a name far too long to fit" },
      { key: "b", depth: 0, label: "short" },
    ];
    const setup = await mount(
      inKit(
        <box flexDirection="row" height={6}>
          <box width={16} flexShrink={0} zIndex={1} flexDirection="column">
            <Tree
              nodes={nodes}
              open={new Set()}
              onOpenChange={() => {}}
              cursor="b"
              onCursorChange={() => {}}
            />
          </box>
          <box flexGrow={1} flexDirection="column">
            <Line>{"x".repeat(30)}</Line>
          </box>
        </box>,
      ),
      { width: 50, height: 8 },
    );
    const cut = `    a name far… ${"x".repeat(30)}`;
    expect(lines(await step(setup))[0]).toBe(cut);
    let frame = await step(setup, () => setup.mockMouse.moveTo(6, 0));
    expect(lines(frame)[0]).toBe(`    a name far too long to fit ${"x".repeat(15)}`);
    frame = await step(setup, () => setup.mockMouse.moveTo(6, 1));
    expect(lines(frame)[0]).toBe(cut);
    await step(setup, () => setup.mockMouse.moveTo(6, 0));
    frame = await step(setup, () => setup.mockMouse.moveTo(45, 4));
    expect(lines(frame)[0]).toBe(cut);
  });

  test("a full label too long for the room to its right moves left to fit on screen", async () => {
    const label = "abcdefghij klmnopqrst uvwxy";
    const setup = await mount(
      inKit(
        <box width={20} flexDirection="column" height={4}>
          <Tree
            nodes={[{ key: "a", depth: 0, label }]}
            open={new Set()}
            onOpenChange={() => {}}
            cursor={undefined}
            onCursorChange={() => {}}
          />
        </box>,
      ),
      { width: 30, height: 6 },
    );
    await step(setup);
    const frame = await step(setup, () => setup.mockMouse.moveTo(6, 0));
    expect(lines(frame)[0]).toBe(`› ${label}`);
  });

  test("the full label is not shown with the mouse over the scrollbar", async () => {
    const setup = await mount(
      inKit(
        <box width={16} flexDirection="column" height={4}>
          <Tree
            nodes={[{ key: "a", depth: 0, label: "a name too long to fit" }]}
            open={new Set()}
            onOpenChange={() => {}}
            cursor={undefined}
            onCursorChange={() => {}}
          />
        </box>,
      ),
      { width: 40, height: 6 },
    );
    await step(setup);
    let frame = await step(setup, () => setup.mockMouse.moveTo(15, 0));
    expect(frame).not.toContain("too long to fit");
    frame = await step(setup, () => setup.mockMouse.moveTo(6, 0));
    expect(frame).toContain("too long to fit");
  });

  test("with no nodes, it shows the empty text where a top label starts", async () => {
    const { setup } = await mountTree({ nodes: [] });
    expect(lines(setup.captureCharFrame())[0]).toBe("    Nothing to show");
  });
});
