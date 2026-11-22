import { describe, expect, test } from "bun:test";
import type { TextRenderable } from "@opentui/core";
import { act } from "react";
import { renderersPerTest, type Setup, step } from "./harness.ts";

const mount = renderersPerTest();

const ASCII = "hello world";
const CJK = "日本語テキスト";
const COMBINING = "café au lait";

function Page() {
  return (
    <box flexDirection="column">
      <text id="ascii" content={ASCII} />
      <text id="cjk" content={CJK} />
      <text id="combining" content={COMBINING} />
    </box>
  );
}

function node(setup: Setup, id: string): TextRenderable {
  const found = setup.renderer.root.findDescendantById(id);
  if (!found) throw new Error(`no node ${id}`);
  return found as TextRenderable;
}

function offsets(setup: Setup) {
  return Object.fromEntries(
    ["ascii", "cjk", "combining"].map((id) => [id, node(setup, id).getSelection()]),
  );
}

describe("a mouse selection over text nodes", () => {
  test("reports start and end per node in display columns, end exclusive", async () => {
    const setup = await mount(<Page />);
    await step(setup, () => setup.mockMouse.drag(2, 1, 5, 1));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("本語");
    expect(node(setup, "cjk").getSelection()).toEqual({ start: 2, end: 6 });

    await step(setup, () => setup.mockMouse.drag(0, 2, 4, 2));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("café ");
    expect(node(setup, "combining").getSelection()).toEqual({ start: 0, end: 5 });
  });

  test("across several nodes, each selected node reports its own range and keeps its id", async () => {
    const setup = await mount(<Page />);
    await step(setup, () => setup.mockMouse.drag(6, 0, 3, 2));
    const selection = setup.renderer.getSelection();
    expect(selection?.selectedRenderables.map((r) => r.id)).toEqual(["ascii", "cjk", "combining"]);
    expect(offsets(setup)).toEqual({
      ascii: { start: 6, end: 11 },
      cjk: { start: 0, end: 14 },
      combining: { start: 0, end: 4 },
    });
    expect(selection?.getSelectedText()).toBe(`world\n${CJK}\ncafé`);
  });

  test("a double click selects a word and a triple click the line", async () => {
    const setup = await mount(<Page />);
    await step(setup, async () => {
      await setup.mockMouse.click(7, 0);
      await setup.mockMouse.click(7, 0);
    });
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("world");
    await step(setup, () => setup.mockMouse.click(7, 0));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe(ASCII);
  });

  test("shift and arrows do not move a selection over plain text", async () => {
    const setup = await mount(<Page />);
    await step(setup, () => setup.mockMouse.drag(0, 0, 4, 0));
    await step(setup, () => setup.mockInput.pressArrow("right", { shift: true }));
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("hello");
  });
});

describe("a selection driven from code", () => {
  test("startSelection and updateSelection select like a drag but emit no selection event", async () => {
    const setup = await mount(<Page />);
    const ascii = node(setup, "ascii");
    const events: string[] = [];
    setup.renderer.on("selection", (selection) => events.push(selection.getSelectedText()));
    await act(async () => {
      setup.renderer.startSelection(ascii, 0, 0);
      setup.renderer.updateSelection(ascii, 4, 0, { finishDragging: true });
    });
    await setup.renderOnce();
    expect(ascii.getSelection()).toEqual({ start: 0, end: 5 });
    expect(setup.renderer.getSelection()?.getSelectedText()).toBe("hello");
    expect(events).toEqual([]);
  });
});

describe("lineInfo of a wrapped text", () => {
  test("gives each visual line's start and width in display columns and its source line; the max is the longest source line", async () => {
    const setup = await mount(
      <box flexDirection="column" width={10}>
        <text id="words" wrapMode="word" content={"alpha beta gamma\nzeta"} />
        <text id="wide" wrapMode="char" content="日本語テキスト" />
      </box>,
    );
    await step(setup);
    expect(node(setup, "words").lineInfo).toEqual({
      lineStartCols: [0, 11, 17],
      lineWidthCols: [10, 5, 4],
      lineWidthColsMax: 16,
      lineSources: [0, 0, 1],
      lineWraps: [0, 1, 0],
    });
    const wide = node(setup, "wide").lineInfo;
    expect(wide.lineWidthCols).toEqual([10, 4]);
    expect(wide.lineStartCols).toEqual([0, 10]);
  });
});
