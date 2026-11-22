import { expect, test } from "bun:test";
import { useKeyboard } from "@opentui/react";
import { act, useState } from "react";
import { renderersPerTest, step } from "./harness.ts";

const mount = renderersPerTest();

function KeyLog({ log }: { log: string[] }) {
  useKeyboard((key) => {
    log.push(key.name);
  });
  return <input focused width={20} />;
}

test("captureCharFrame returns the drawn characters, and captureSpans their colours", async () => {
  const setup = await mount(<text content="hello" fg="#ff0000" />, { width: 10, height: 2 });
  expect(setup.captureCharFrame().split("\n")[0]).toBe("hello     ");
  const spans = setup.captureSpans();
  const first = spans.lines[0]?.spans[0];
  expect(first?.text).toStartWith("hello");
  expect(first?.fg.toInts()).toEqual([255, 0, 0, 255]);
});

test('pressKey("tab") types the letters t, a, b', async () => {
  const log: string[] = [];
  const setup = await mount(<KeyLog log={log} />);
  const frame = await step(setup, () => setup.mockInput.pressKey("tab"));
  expect(log).toEqual(["t", "a", "b"]);
  expect(frame.split("\n")[0]?.trim()).toBe("tab");
});

test('pressKey("TAB") with a key code name presses the key', async () => {
  const log: string[] = [];
  const setup = await mount(<KeyLog log={log} />);
  await step(setup, () => setup.mockInput.pressKey("TAB"));
  expect(log).toEqual(["tab"]);
});

test("pressTab, pressArrow and pressEnter press the keys, and enter is named return", async () => {
  const log: string[] = [];
  const setup = await mount(<KeyLog log={log} />);
  await step(setup, () => {
    setup.mockInput.pressTab();
    setup.mockInput.pressArrow("down");
    setup.mockInput.pressEnter();
  });
  expect(log).toEqual(["tab", "down", "return"]);
});

function ClickRows(props: { onClick: (row: string) => void; onAdd: (add: () => void) => void }) {
  const [rows, setRows] = useState(["target"]);
  props.onAdd(() => setRows(["new row", ...rows]));
  return (
    <box flexDirection="column">
      {rows.map((row) => (
        // biome-ignore lint/a11y/noStaticElementInteractions: an OpenTUI element, not a DOM one.
        <text key={row} content={row} onMouseDown={() => props.onClick(row)} />
      ))}
    </box>
  );
}

async function mountClickRows() {
  const clicks: string[] = [];
  let add: () => void = () => {};
  const setup = await mount(
    <ClickRows
      onClick={(row) => clicks.push(row)}
      onAdd={(fn) => {
        add = fn;
      }}
    />,
    { useMouse: true },
  );
  const rowOf = (label: string) =>
    setup
      .captureCharFrame()
      .split("\n")
      .findIndex((row) => row.startsWith(label));
  return { setup, clicks, rowOf, addRow: () => add() };
}

test("a click at a position read from an old frame hits whatever is there now", async () => {
  const { setup, clicks, rowOf, addRow } = await mountClickRows();
  const staleY = rowOf("target");
  expect(staleY).toBe(0);
  await step(setup, () => addRow());
  await setup.mockMouse.click(1, staleY);
  expect(clicks).toEqual(["new row"]);
  const freshY = rowOf("target");
  expect(freshY).toBe(1);
  await setup.mockMouse.click(1, freshY);
  expect(clicks).toEqual(["new row", "target"]);
});

test("a click sent after a state change but before a frame is drawn hits the old layout", async () => {
  const { setup, clicks, addRow } = await mountClickRows();
  await act(async () => addRow());
  await setup.mockMouse.click(1, 0);
  expect(clicks).toEqual(["target"]);
});
