import { describe, expect, test } from "bun:test";
import { useSyncExternalStore } from "react";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { rendererColours } from "../../../../src/tui/theme.tsx";
import { Reader, type ReaderProps } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { DARK_LOOK, type Mounted, mountPerTest, step } from "../../render.ts";
import { cellColours, columnOf, inKit, lines, lineWith, rowOf } from "../helpers.tsx";

const mount = mountPerTest();

const SIZE = { width: 40, height: 16, ...rendererColours(DARK_LOOK) };
/** The tab row's rule: the width less the border and the scrollbar's column. */
const RULE = "─".repeat(SIZE.width - 3);
/** The border's two rows and the line above the page. */
const VIEWPORT = SIZE.height - 3;

type Props = Partial<ReaderProps> & { readonly body: ReaderProps["body"] };

async function mountReader(props: Props, size = SIZE) {
  const setup = await mount(inKit(<Reader title="A page" focused {...props} />), size);
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  const press = (key: string, modifiers?: { shift?: boolean }) =>
    step(setup, () => setup.mockInput.pressKey(key, modifiers));
  const click = async (text: string) => {
    const frame = setup.captureCharFrame();
    const column = columnOf(lineWith(frame, text), text);
    await step(setup, () => setup.mockMouse.click(column, rowOf(frame, text)));
    return step(setup);
  };
  return { setup, press, click };
}

/** The text inside the reader's border on each row of the viewport. */
function shownRows(frame: string, viewport = VIEWPORT): string[] {
  return lines(frame)
    .slice(2, 2 + viewport)
    .map((line) => line.slice(1, -2).trimEnd())
    .filter((line, index, all) => line !== "" || all.slice(index).some((rest) => rest !== ""));
}

/** The background of the first cell of `text`. */
function backgroundAt(setup: Mounted, text: string): string | undefined {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  return cellColours(setup.captureSpans(), row)[columnOf(lines(frame)[row] ?? "", text)]?.bg;
}

const TABS = [
  "::: tabs",
  "::: tab One",
  "first body",
  "",
  "::: details Inside one",
  ":::",
  ":::",
  "::: tab Two",
  "second body",
  ":::",
  ":::",
  "",
  "::: details After",
  ":::",
].join("\n");

describe("tabs in the reader", () => {
  test("left and right on the row switch the tab, and a click on a tab switches to it", async () => {
    const { setup, press, click } = await mountReader({ body: TABS });
    await press("TAB");
    expect(backgroundAt(setup, "◆ One")).toBe(DARK.colours.selection);
    const second = shownRows(await press("ARROW_RIGHT"));
    expect(second.slice(0, 3)).toEqual(["  One ◆ Two", RULE, "second body"]);
    expect(second.join("\n")).not.toContain("first body");
    // Past the last tab the key does nothing.
    expect(shownRows(await press("ARROW_RIGHT"))[2]).toBe("second body");
    expect(shownRows(await press("ARROW_LEFT"))[2]).toBe("first body");
    await press("TAB");
    await press("TAB");
    expect(backgroundAt(setup, "▸ After")).toBe(DARK.colours.selection);
    const clicked = shownRows(await click("Two"));
    expect(clicked[2]).toBe("second body");
    // The click gave the row focus.
    expect(backgroundAt(setup, "◆ Two")).toBe(DARK.colours.selection);
    expect(backgroundAt(setup, "▸ After")).toBe(DARK.colours.background);
  });

  test("a hidden tab's content has no stops: tab goes from the row to the open tab's", async () => {
    const { setup, press } = await mountReader({ body: TABS });
    await press("TAB");
    await press("TAB");
    expect(backgroundAt(setup, "▸ Inside one")).toBe(DARK.colours.selection);
    await press("TAB", { shift: true });
    await press("ARROW_RIGHT");
    await press("TAB");
    expect(backgroundAt(setup, "▸ After")).toBe(DARK.colours.selection);
  });
});

const DETAILS = [
  "::: details More",
  "hidden words",
  "",
  "::: details Nested",
  ":::",
  ":::",
  "",
  "::: details Last",
  ":::",
].join("\n");

describe("expanders in the reader", () => {
  test("enter, space and a click open and close one", async () => {
    const { setup, press, click } = await mountReader({ body: DETAILS });
    expect(shownRows(setup.captureCharFrame())).toEqual(["▸ More", "", "▸ Last"]);
    await press("TAB");
    expect(shownRows(await press("RETURN"))).toEqual([
      "▾ More",
      "  hidden words",
      "",
      "  ▸ Nested",
      "",
      "▸ Last",
    ]);
    expect(backgroundAt(setup, "▾ More")).toBe(DARK.colours.selection);
    expect(shownRows(await press(" "))).toEqual(["▸ More", "", "▸ Last"]);
    expect(shownRows(await click("Last"))).toEqual(["▸ More", "", "▾ Last"]);
    expect(backgroundAt(setup, "▾ Last")).toBe(DARK.colours.selection);
    expect(shownRows(await click("More"))[0]).toBe("▾ More");
    // A second click on an open expander's title closes it.
    expect(shownRows(await click("Last"))).toEqual([
      "▾ More",
      "  hidden words",
      "",
      "  ▸ Nested",
      "",
      "▸ Last",
    ]);
    expect(shownRows(await click("More"))).toEqual(["▸ More", "", "▸ Last"]);
  });

  test("a closed expander's content has no stops", async () => {
    const { setup, press } = await mountReader({ body: DETAILS });
    await press("TAB");
    await press("TAB");
    expect(backgroundAt(setup, "▸ Last")).toBe(DARK.colours.selection);
    await press("TAB", { shift: true });
    await press("RETURN");
    await press("TAB");
    expect(backgroundAt(setup, "▸ Nested")).toBe(DARK.colours.selection);
  });
});

function bodyStore(initial: string) {
  let body = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => body,
    set(value: string) {
      body = value;
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

function Changing({ store }: { store: ReturnType<typeof bodyStore> }) {
  const body = useSyncExternalStore(store.subscribe, store.get);
  return <Reader title="A page" body={body} focused />;
}

describe("the blocks' state", () => {
  test("the open tab and expanders last through a new body while the reader stays mounted", async () => {
    const store = bodyStore(TABS);
    const setup = await mount(inKit(<Changing store={store} />), SIZE);
    await step(setup);
    await step(setup, () => setup.mockInput.pressKey("TAB"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    await step(setup, () => setup.mockInput.pressKey("TAB"));
    await step(setup, () => setup.mockInput.pressKey("RETURN"));
    const changed = TABS.replace("second body", "second body, changed elsewhere");
    const rows = shownRows(await step(setup, () => store.set(changed)));
    expect(rows).toEqual(["  One ◆ Two", RULE, "second body, changed elsewhere", "", "▾ After"]);
  });
});

describe("read-only", () => {
  test("a read-only reader draws a task and gives it no stop", async () => {
    const ticked: number[] = [];
    const data = {
      tick: async (line: number) => {
        ticked.push(line);
      },
    };
    const body = "- [ ] a task";
    const writing = await mountReader({ body, data });
    await writing.press("TAB");
    expect(backgroundAt(writing.setup, "□ a task")).toBe(DARK.colours.selection);
    await writing.press(" ");
    await writing.press("RETURN");
    expect(ticked).toEqual([0, 0]);

    const reading = await mountReader({ body, data, readOnly: true });
    await reading.press("TAB");
    await reading.press(" ");
    await reading.press("RETURN");
    await reading.click("a task");
    expect(shownRows(reading.setup.captureCharFrame())).toEqual(["□ a task"]);
    expect(backgroundAt(reading.setup, "□ a task")).toBe(DARK.colours.background);
    expect(ticked).toEqual([0, 0]);
  });
});

describe("nesting", () => {
  test("32 nested blocks draw, and a 33rd shows as text", async () => {
    const opens = Array.from({ length: 33 }, (_, n) => `::: details L${n + 1} open=yes`);
    const body = [...opens, "deepest", ...opens.map(() => ":::")].join("\n");
    const size = { ...SIZE, width: 100, height: 40 };
    const { setup } = await mountReader({ body }, size);
    const rows = shownRows(setup.captureCharFrame(), size.height - 3);
    expect(rows[0]).toBe("▾ L1");
    expect(rows[31]).toBe(`${"  ".repeat(31)}▾ L32`);
    expect(rows[32]).toBe(`${"  ".repeat(32)}::: details L33 open=yes deepest`);
    expect(lineWith(setup.captureCharFrame(), "A page")).toContain("▲ 2 problems");
  });
});
