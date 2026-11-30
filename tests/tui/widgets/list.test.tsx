import { describe, expect, test } from "bun:test";
import { act, useState } from "react";
import { DARK } from "../../../src/core/themes/dark.ts";
import { rendererColours } from "../../../src/tui/theme.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { DARK_LOOK, mountPerTest, step } from "../render.ts";
import { cellColours, cellOf, cursorLine, inKit, lines, rowOf, thumbOf } from "./helpers.tsx";

const mount = mountPerTest();

const PAGE_UP = "\x1b[5~";
const PAGE_DOWN = "\x1b[6~";

const ITEMS = Array.from({ length: 30 }, (_, i) => `item ${String(i).padStart(2, "0")}`);

interface Seen {
  cursor: RowKey | undefined;
  focusRequests: number;
}

function ListUnderTest(props: {
  items?: readonly string[];
  seen: Seen;
  focused?: boolean;
  title?: string;
  empty?: string;
}) {
  const { seen } = props;
  const [cursor, setCursor] = useState<RowKey | undefined>(seen.cursor);
  return (
    <box height={8} flexDirection="column">
      <List
        items={props.items ?? ITEMS}
        itemKey={(item) => item}
        cursor={cursor}
        onCursorChange={(key) => {
          seen.cursor = key;
          setCursor(key);
        }}
        focused={props.focused ?? true}
        onFocusRequest={() => {
          seen.focusRequests++;
        }}
        {...(props.title === undefined ? {} : { title: props.title })}
        {...(props.empty === undefined ? {} : { empty: props.empty })}
      />
    </box>
  );
}

async function mountList(props: Omit<Parameters<typeof ListUnderTest>[0], "seen"> = {}) {
  const seen: Seen = { cursor: undefined, focusRequests: 0 };
  const setup = await mount(inKit(<ListUnderTest seen={seen} {...props} />), {
    height: 12,
    ...rendererColours(DARK_LOOK),
  });
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  return { setup, seen };
}

let showLater: () => void = () => {};

function Later() {
  const [shown, setShown] = useState(false);
  showLater = () => setShown(true);
  return shown ? <ListUnderTest seen={{ cursor: "item 20", focusRequests: 0 }} /> : null;
}

describe("a list", () => {
  test("draws the rows on screen, with the cursor on the first", async () => {
    const { setup } = await mountList();
    const frame = setup.captureCharFrame();
    // The last column is the scrollbar.
    expect(cursorLine(frame)).toMatch(/item 00 +█$/);
    expect(frame).toContain("item 07");
    expect(frame).not.toContain("item 08");
  });

  test("keys move the cursor and scroll it into view", async () => {
    const { setup, seen } = await mountList();
    const press = (key: string) => step(setup, () => setup.mockInput.pressKey(key));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen.cursor).toBe("item 01");
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(seen.cursor).toBe("item 00");
    await press(PAGE_DOWN);
    expect(seen.cursor).toBe("item 08");
    let frame = setup.captureCharFrame();
    expect(cursorLine(frame)).toContain("item 08");
    expect(rowOf(frame, "item 08")).toBe(7);
    await press(PAGE_UP);
    expect(seen.cursor).toBe("item 00");
    await press("END");
    expect(seen.cursor).toBe("item 29");
    frame = setup.captureCharFrame();
    expect(rowOf(frame, "item 29")).toBe(7);
    expect(frame).not.toContain("item 21");
    await press("HOME");
    expect(seen.cursor).toBe("item 00");
    expect(rowOf(setup.captureCharFrame(), "item 00")).toBe(0);
  });

  test("the cursor row has the selection colour while focused, the surface colour when not", async () => {
    const backgrounds = (setup: Awaited<ReturnType<typeof mountList>>["setup"], row: number) =>
      new Set(
        cellColours(setup.captureSpans(), row)
          .slice(0, 10)
          .map((cell) => cell.bg),
      );
    const focused = await mountList();
    await step(focused.setup, () => focused.setup.mockInput.pressArrow("down"));
    expect(backgrounds(focused.setup, 0)).toEqual(new Set([DARK.colours.background]));
    expect(backgrounds(focused.setup, 1)).toEqual(new Set([DARK.colours.selection]));
    const blurred = await mountList({ focused: false });
    expect(backgrounds(blurred.setup, 0)).toEqual(new Set([DARK.colours.surface]));
  });

  test("an unfocused list takes no keys", async () => {
    const { setup, seen } = await mountList({ focused: false });
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen.cursor).toBeUndefined();
  });

  test("a click moves the cursor and asks for focus", async () => {
    const { setup, seen } = await mountList({ focused: false });
    const at = cellOf(setup, "item 03");
    const frame = await step(setup, () => setup.mockMouse.click(at.x, at.y));
    expect(seen.cursor).toBe("item 03");
    expect(seen.focusRequests).toBe(1);
    expect(cursorLine(frame)).toContain("item 03");
  });

  test("the wheel scrolls the rows and leaves the cursor", async () => {
    const { setup, seen } = await mountList();
    let frame = await step(setup, () => setup.mockMouse.scroll(4, 2, "down"));
    expect(lines(frame)[0]).not.toContain("item 00");
    expect(seen.cursor).toBeUndefined();
    frame = await step(setup, () => setup.mockMouse.scroll(4, 2, "up"));
    expect(lines(frame)[0]).toContain("item 00");
  });

  test("opened with the cursor on a far row, it scrolls to show it once it is laid out", async () => {
    const setup = await mount(inKit(<Later />), { height: 12 });
    await act(async () => showLater());
    // The layout that measures the rows sets the state, so it runs in act.
    await act(async () => setup.renderOnce());
    const frame = await step(setup);
    expect(rowOf(frame, "item 20")).toBe(7);
    expect(cursorLine(frame)).toContain("item 20");
  });

  test("with no items, its row keys are not offered and pass the key to the command below", async () => {
    const seen: Seen = { cursor: undefined, focusRequests: 0 };
    const { setup, ran } = await mountApp(mount, {
      settings: { keyBindings: { "app.quit": ["down"] } },
      renderer: { width: 80, height: 16 },
      children: <ListUnderTest seen={seen} items={[]} />,
    });
    const frame = await step(setup);
    expect(footerOf(frame)).toContain("↓ Quit");
    expect(footerOf(frame)).not.toContain("Move");
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(ran).toEqual(["quit"]);
  });

  test("with no items, it shows the empty text where a row's text starts", async () => {
    const { setup } = await mountList({ items: [], empty: "No tickets" });
    expect(lines(setup.captureCharFrame())[0]).toBe("  No tickets");
  });
});

let fill: () => void = () => {};

function Filled() {
  const [items, setItems] = useState<readonly string[]>([]);
  fill = () => setItems(ITEMS.slice(0, 12));
  return <ListUnderTest seen={{ cursor: undefined, focusRequests: 0 }} items={items} />;
}

test("rows that arrive after the list has its height give the thumb their share", async () => {
  const setup = await mount(inKit(<Filled />), { height: 12, ...rendererColours(DARK_LOOK) });
  await step(setup);
  await step(setup, () => fill());
  await step(setup);
  const { drawn, share } = thumbOf(setup);
  expect(share).toBeGreaterThan(5);
  expect(Math.abs(drawn - share)).toBeLessThanOrEqual(1);
});
