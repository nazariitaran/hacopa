import { expect, test } from "bun:test";
import {
  ScrollBarRenderable,
  ScrollBoxRenderable,
  type SelectRenderable,
  type TabSelectRenderable,
  type TextareaRenderable,
  TextRenderable,
  TextTableRenderable,
} from "@opentui/core";
import { contextOf, extendForFile, renderersPerTest, step } from "./harness.ts";

declare module "@opentui/react" {
  interface OpenTUIComponents {
    "probe-text-table": typeof TextTableRenderable;
  }
}
extendForFile({ "probe-text-table": TextTableRenderable });

const mount = renderersPerTest();

const options = ["alpha", "beta", "gamma", "delta", "epsilon", "zeta", "eta", "theta"].map(
  (name) => ({ name, description: "" }),
);

test("a click on a select row does not move its selection or fire onChange, but reaches onMouseDown", async () => {
  const changes: number[] = [];
  const downs: number[] = [];
  let select: SelectRenderable | null = null;
  const setup = await mount(
    <select
      ref={(r: SelectRenderable | null) => {
        select = r;
      }}
      options={options}
      showDescription={false}
      width={20}
      height={8}
      focused
      onChange={(index: number) => changes.push(index)}
      onMouseDown={(event) => downs.push(event.y)}
    />,
    { useMouse: true },
  );
  const frame = setup.captureCharFrame();
  const gammaRow = frame.split("\n").findIndex((row) => row.includes("gamma"));
  expect(gammaRow).toBeGreaterThan(0);
  await setup.mockMouse.click(3, gammaRow);
  await setup.renderOnce();
  expect((select as SelectRenderable | null)?.getSelectedIndex()).toBe(0);
  expect(changes).toEqual([]);
  expect(downs).toEqual([gammaRow]);
});

test("the wheel over a select does not move it, the keyboard does", async () => {
  const changes: number[] = [];
  let select: SelectRenderable | null = null;
  const setup = await mount(
    <select
      ref={(r: SelectRenderable | null) => {
        select = r;
      }}
      options={options}
      showDescription={false}
      width={20}
      height={3}
      focused
      onChange={(index: number) => changes.push(index)}
    />,
    { useMouse: true },
  );
  await setup.mockMouse.scroll(3, 1, "down");
  await setup.renderOnce();
  expect((select as SelectRenderable | null)?.getSelectedIndex()).toBe(0);
  await step(setup, () => setup.mockInput.pressArrow("down"));
  expect((select as SelectRenderable | null)?.getSelectedIndex()).toBe(1);
  expect(changes).toEqual([1]);
});

test("a click on a tab does not select it, the keyboard does", async () => {
  const changes: number[] = [];
  let tabs: TabSelectRenderable | null = null;
  const setup = await mount(
    <tab-select
      ref={(r: TabSelectRenderable | null) => {
        tabs = r;
      }}
      options={options.slice(0, 3)}
      tabWidth={10}
      width={30}
      focused
      onChange={(index: number) => changes.push(index)}
    />,
    { useMouse: true },
  );
  const frame = setup.captureCharFrame();
  const row = frame.split("\n").findIndex((line) => line.includes("gamma"));
  const column = frame.split("\n")[row]?.indexOf("gamma") ?? -1;
  expect(column).toBeGreaterThan(0);
  await setup.mockMouse.click(column + 1, row);
  await setup.renderOnce();
  expect((tabs as TabSelectRenderable | null)?.getSelectedIndex()).toBe(0);
  expect(changes).toEqual([]);
  await step(setup, () => setup.mockInput.pressArrow("right"));
  expect((tabs as TabSelectRenderable | null)?.getSelectedIndex()).toBe(1);
});

test("a text table aligns per column; a click selects nothing and a drag selects text", async () => {
  const cell = (text: string) => [{ __isChunk: true as const, text }];
  let table: TextTableRenderable | null = null;
  const setup = await mount(
    <probe-text-table
      ref={(r: TextTableRenderable | null) => {
        table = r;
      }}
      content={[
        [cell("id"), cell("title")],
        [cell("1"), cell("first")],
        [cell("22"), cell("second")],
      ]}
      columnAlignments={["right", "left"]}
      columnWidthMode="full"
      width={30}
    />,
    { useMouse: true },
  );
  const frame = setup.captureCharFrame();
  const rows = frame.split("\n");
  const firstRow = rows.find((row) => row.includes("first")) ?? "";
  const secondRow = rows.find((row) => row.includes("second")) ?? "";
  // Right-aligned ids end in the same column.
  expect(firstRow.indexOf("1") + 1).toBe(secondRow.indexOf("22") + 2);
  const y = rows.indexOf(secondRow);
  await setup.mockMouse.click(secondRow.indexOf("second") + 1, y);
  await setup.renderOnce();
  expect((table as TextTableRenderable | null)?.hasSelection()).toBe(false);
  await setup.mockMouse.drag(secondRow.indexOf("second"), y, secondRow.indexOf("second") + 5, y);
  await setup.renderOnce();
  expect((table as TextTableRenderable | null)?.getSelectedText()).toBe("second");
});

test("a click puts focus on a textarea and the wheel scrolls a scrollbox", async () => {
  let textarea: TextareaRenderable | null = null;
  let scrollbox: ScrollBoxRenderable | null = null;
  const lines = Array.from({ length: 30 }, (_, i) => `line ${i}`);
  const setup = await mount(
    <box flexDirection="column">
      <textarea
        ref={(r: TextareaRenderable | null) => {
          textarea = r;
        }}
        height={2}
        width={20}
        initialValue="hello"
      />
      <scrollbox
        ref={(r: ScrollBoxRenderable | null) => {
          scrollbox = r;
        }}
        height={5}
      >
        {lines.map((line) => (
          <text key={line} content={line} />
        ))}
      </scrollbox>
    </box>,
    { useMouse: true },
  );
  await setup.mockMouse.click(1, 0);
  await setup.renderOnce();
  expect(setup.renderer.currentFocusedRenderable).toBe(textarea);
  await setup.mockMouse.scroll(2, 4, "down");
  await setup.renderOnce();
  expect((scrollbox as ScrollBoxRenderable | null)?.scrollTop).toBeGreaterThan(0);
});

test("a textarea draws control characters in caret notation and keeps them in its text", async () => {
  const value = "a\u001b]52;c;aGk=\u0007b\u0000c";
  let textarea: TextareaRenderable | null = null;
  const setup = await mount(
    <textarea
      ref={(r: TextareaRenderable | null) => {
        textarea = r;
      }}
      width={30}
      height={1}
      initialValue={value}
    />,
  );
  const [line] = setup.captureCharFrame().split("\n");
  expect(line).toStartWith("a^[]52;c;aGk=^Gb^@c");
  expect(line).not.toContain("\u001b");
  expect((textarea as TextareaRenderable | null)?.plainText).toBe(value);
});

test("a scrollbar given its view before its content keeps the thumb at its smallest", async () => {
  const setup = await mount(<box />, { width: 3, height: 20 });
  const bar = new ScrollBarRenderable(contextOf(setup.renderer), {
    orientation: "vertical",
    width: 1,
    height: 20,
    showArrows: false,
  });
  setup.renderer.root.add(bar);
  const thumbRows = async () => {
    await setup.renderOnce();
    return setup
      .captureCharFrame()
      .split("\n")
      .filter((line) => /[█▀▄]/.test(line)).length;
  };
  bar.viewportSize = 20;
  bar.scrollSize = 40;
  expect(await thumbRows()).toBeLessThan(4);
  // The same view again is ignored; another one and back sizes the thumb.
  bar.viewportSize = 20;
  expect(await thumbRows()).toBeLessThan(4);
  bar.viewportSize = 0;
  bar.viewportSize = 20;
  expect(await thumbRows()).toBe(10);
});

test("a scrollbox sizes its own thumb though its content arrives after it", async () => {
  const setup = await mount(<box />, { width: 20, height: 24 });
  const scrollbox = new ScrollBoxRenderable(contextOf(setup.renderer), { width: 20, height: 24 });
  setup.renderer.root.add(scrollbox);
  await setup.renderOnce();
  const content = Array.from({ length: 96 }, (_, n) => `row ${n}`).join("\n");
  scrollbox.add(new TextRenderable(contextOf(setup.renderer), { content, flexShrink: 0 }));
  await setup.renderOnce();
  await setup.renderOnce();
  const thumb = setup
    .captureCharFrame()
    .split("\n")
    .filter((line) => /[█▀▄]$/.test(line));
  expect(thumb.length).toBe(6);
});
