import { describe, expect, test } from "bun:test";
import type { ScrollBoxRenderable } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import { act, useRef, useState } from "react";
import { Select, type SelectOption } from "../../../src/tui/widgets/select.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { CURSOR, columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const OPTIONS = [
  { value: "dark", label: "Dark" },
  { value: "light", label: "Light" },
  { value: "monokai", label: "Monokai" },
];

interface Seen {
  values: string[];
  focusRequests: number;
}

let setFocus: (focused: boolean) => void = () => {};
let setOptions: (options: readonly SelectOption[]) => void = () => {};

function SelectUnderTest(props: {
  seen: Seen;
  focused: boolean;
  options: readonly SelectOption[];
}) {
  const { seen } = props;
  const [value, setValue] = useState("light");
  const [focused, setFocused] = useState(props.focused);
  const [options, setShownOptions] = useState(props.options);
  setFocus = setFocused;
  setOptions = setShownOptions;
  return (
    <box flexDirection="column" width={20}>
      <Select
        options={options}
        value={value}
        onChange={(next) => {
          seen.values.push(next);
          setValue(next);
        }}
        focused={focused}
        onFocusRequest={() => {
          seen.focusRequests++;
          setFocused(true);
        }}
      />
      <Line>below one</Line>
      <Line>below two</Line>
      <Line>below three</Line>
      <Line>{`value ${value}`}</Line>
    </box>
  );
}

async function mountSelect(focused = true, options: readonly SelectOption[] = OPTIONS) {
  const seen: Seen = { values: [], focusRequests: 0 };
  const clock = new ManualClock();
  const setup = await mount(
    inKit(<SelectUnderTest seen={seen} focused={focused} options={options} />),
    { clock, height: 12 },
  );
  await step(setup);
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  return { setup, seen, pressEscape };
}

function shown(frame: string): string[] {
  return lines(frame).slice(0, 5);
}

describe("a select", () => {
  test("shows the chosen option, closed", async () => {
    const { setup } = await mountSelect();
    expect(shown(setup.captureCharFrame())).toEqual([
      "Light             ▾",
      "below one",
      "below two",
      "below three",
      "value light",
    ]);
  });

  test("enter opens the list over what is below, on the chosen option", async () => {
    const { setup } = await mountSelect();
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(shown(frame)).toEqual([
      "Light             ▾",
      "  Dark",
      `${CURSOR} Light`,
      "  Monokai",
      "value light",
    ]);
  });

  test("space opens it too", async () => {
    const { setup } = await mountSelect();
    const frame = await step(setup, () => setup.mockInput.pressKey(" "));
    expect(frame).toContain("Monokai");
  });

  test("closed, left and right choose the option before and after, and stop at the ends", async () => {
    const { setup, seen } = await mountSelect();
    await step(setup, () => setup.mockInput.pressArrow("right"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    let frame = await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(seen.values).toEqual(["monokai"]);
    expect(shown(frame)[0]).toBe("Monokai           ▾");
    expect(frame).not.toContain(`${CURSOR} `);

    for (let press = 0; press < 3; press++) {
      frame = await step(setup, () => setup.mockInput.pressArrow("left"));
    }
    expect(seen.values).toEqual(["monokai", "light", "dark"]);
    expect(shown(frame)[0]).toBe("Dark              ▾");
  });

  test("with nothing chosen, right chooses the first option", async () => {
    const { setup, seen } = await mountSelect(true, [
      { value: "a", label: "A" },
      { value: "b", label: "B" },
    ]);
    await step(setup, () => setup.mockInput.pressArrow("right"));
    expect(seen.values).toEqual(["a"]);
  });

  test("the arrows move in the open list, and enter chooses and closes it", async () => {
    const { setup, seen } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.values).toEqual(["monokai"]);
    expect(shown(frame)).toEqual([
      "Monokai           ▾",
      "below one",
      "below two",
      "below three",
      "value monokai",
    ]);
  });

  test("escape closes the list and changes nothing", async () => {
    const { setup, seen, pressEscape } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("up"));
    const frame = await pressEscape();
    expect(seen.values).toEqual([]);
    expect(lineWith(frame, "below one")).toBe("below one");
    expect(frame).toContain("value light");
  });

  test("a click opens it and asks for focus, and a click on an option chooses it", async () => {
    const { setup, seen } = await mountSelect(false);
    let frame = await step(setup, () => setup.mockMouse.click(2, 0));
    expect(seen.focusRequests).toBe(1);
    expect(frame).toContain("Monokai");
    frame = await step(setup);
    const row = rowOf(frame, "Dark");
    await step(setup, () => setup.mockMouse.click(columnOf(lineWith(frame, "Dark"), "Dark"), row));
    frame = await step(setup);
    expect(seen.values).toEqual(["dark"]);
    expect(frame).toContain("below one");
    expect(frame).toContain("value dark");
  });

  test("losing focus closes the list", async () => {
    const { setup } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    const frame = await step(setup, () => setFocus(false));
    expect(frame).toContain("below one");
    await step(setup, () => setFocus(true));
    expect(setup.captureCharFrame()).toContain("below one");
  });

  test("without focus, its keys do nothing", async () => {
    const { setup } = await mountSelect(false);
    const frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(frame).toContain("below one");
  });

  test("a second click on the open select closes it", async () => {
    const { setup, seen } = await mountSelect();
    let frame = await step(setup, () => setup.mockMouse.click(2, 0));
    expect(frame).toContain("Monokai");
    frame = await step(setup, () => setup.mockMouse.click(2, 0));
    expect(frame).not.toContain("Monokai");
    expect(seen.values).toEqual([]);
  });

  test("with no options it does not open, and does not open later by itself", async () => {
    for (const open of ["enter", "click"]) {
      const { setup } = await mountSelect(true, []);
      if (open === "enter") await step(setup, () => setup.mockInput.pressEnter());
      else await step(setup, () => setup.mockMouse.click(2, 0));
      const frame = await step(setup, () => setOptions(OPTIONS));
      expect({ open, frame }).toEqual({ open, frame: expect.stringContaining("below one") });
      expect(frame).not.toContain("Monokai");
    }
  });

  test("an open list whose options shrink keeps its cursor on an option", async () => {
    const { setup, seen } = await mountSelect();
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    const frame = await step(setup, () => setOptions(OPTIONS.slice(0, 2)));
    expect(lines(frame).slice(1, 3)).toEqual(["  Dark", `${CURSOR} Light`]);
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.values).toEqual([]);
    expect(setup.captureCharFrame()).toContain("below one");
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressArrow("up"));
    await step(setup, () => setOptions(OPTIONS.slice(0, 1)));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.values).toEqual(["dark"]);
  });

  test("the open list takes every row below it and scrolls past them", async () => {
    const many = Array.from({ length: 15 }, (_, i) => ({
      value: `option ${i + 1}`,
      label: `Option ${i + 1}`,
    }));
    const { setup, seen } = await mountSelect(true, many);
    let frame = await step(setup, () => setup.mockInput.pressEnter());
    expect(unbarred(frame).slice(1, 12)).toEqual(
      Array.from({ length: 11 }, (_, i) => `${i === 0 ? CURSOR : " "} Option ${i + 1}`),
    );
    expect(frame).not.toContain("Option 12");
    for (let i = 0; i < 12; i++) {
      frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    }
    expect(lineWith(frame, "Option 13")).toStartWith(`${CURSOR}`);
    expect(frame).not.toContain("Option 1 ");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.values).toEqual(["option 13"]);
  });
});

const ELEVEN = Array.from({ length: 11 }, (_, i) => ({
  value: `option ${i + 1}`,
  label: `Option ${i + 1}`,
}));

/** The fields a click reached, and the values the select was given. */
const low = { clicks: [] as string[], values: [] as string[] };

/** `count` one-line fields that note a click. */
function Fields(props: { count: number }) {
  return Array.from({ length: props.count }, (_, i) => `field ${i + 1}`).map((label) => (
    <box key={label} height={1} flexShrink={0} onMouseDown={() => low.clicks.push(label)}>
      <Line>{label}</Line>
    </box>
  ));
}

function useLowValue(): [string, (value: string) => void] {
  const [value, setValue] = useState("option 11");
  return [
    value,
    (next) => {
      low.values.push(next);
      setValue(next);
    },
  ];
}

/**
 * The select under `above` fields, in a box that clips at `clip` rows as a page does, with a line
 * after that box as a footer.
 */
function LowSelect(props: { above: number; clip: number | "grow" }) {
  const [value, setValue] = useLowValue();
  return (
    <box flexDirection="column" width={20} height="100%">
      <box
        flexDirection="column"
        overflow="hidden"
        flexShrink={0}
        {...(props.clip === "grow" ? { flexGrow: 1, flexShrink: 1 } : { height: props.clip })}
      >
        <Fields count={props.above} />
        <Select options={ELEVEN} value={value} onChange={setValue} focused />
        <Line>field after</Line>
      </box>
      <Line>footer</Line>
    </box>
  );
}

let scroller: { current: ScrollBoxRenderable | null } = { current: null };

/** The select under 30 fields and over 20 lines, in a scrollbox. */
function ScrolledSelect() {
  const [value, setValue] = useLowValue();
  const body = useRef<ScrollBoxRenderable | null>(null);
  scroller = body;
  return (
    <box flexDirection="column" width={24} height="100%">
      <scrollbox ref={body} flexGrow={1} flexBasis={0}>
        <Fields count={30} />
        <Select options={ELEVEN} value={value} onChange={setValue} focused />
        {Array.from({ length: 20 }, (_, i) => `after ${i + 1}`).map((label) => (
          <Line key={label}>{label}</Line>
        ))}
      </scrollbox>
      <Line>footer</Line>
    </box>
  );
}

/**
 * Runs the change, then draws until the layout's own updates have landed: the list scrolls to
 * the cursor once its rows are measured, and is placed again once it is measured after a resize.
 */
async function settle(setup: Mounted, run: () => unknown): Promise<string> {
  await act(async () => run());
  for (let frame = 0; frame < 2; frame++) await act(async () => setup.renderOnce());
  return step(setup);
}

async function openLow(above: number, clip: number | "grow", height: number) {
  low.clicks = [];
  low.values = [];
  const setup = await mount(inKit(<LowSelect above={above} clip={clip} />), {
    height,
  });
  await step(setup);
  return { setup, frame: await settle(setup, () => setup.mockInput.pressEnter()) };
}

/** The frame's lines without the scrollbars at their ends. */
function unbarred(frame: string): string[] {
  return lines(frame).map((line) => line.replace(/[ \u2580-\u259f]+$/, ""));
}

/** The rows of the frame that show options, and the one the cursor is on. */
function listOf(frame: string): { rows: number[]; cursor: string | undefined } {
  const all = unbarred(frame);
  const rows = all.flatMap((line, row) =>
    new RegExp(`^(${CURSOR} | {2})Option`).test(line) ? [row] : [],
  );
  return {
    rows,
    cursor: all
      .find((line) => line.startsWith(CURSOR))
      ?.slice(2)
      .trim(),
  };
}

describe("a select opened low on a short screen", () => {
  test("with more room above, the list opens above the select and shows the chosen row", async () => {
    const { frame } = await openLow(7, 10, 12);
    expect(unbarred(frame).slice(0, 9)).toEqual([
      "  Option 5",
      "  Option 6",
      "  Option 7",
      "  Option 8",
      "  Option 9",
      "  Option 10",
      `${CURSOR} Option 11`,
      "Option 11         ▾",
      "field after",
    ]);
  });

  test("up and down keep the cursor's row in view", async () => {
    const { setup, frame } = await openLow(7, 10, 12);
    let shown = frame;
    for (let k = 1; k <= 10; k++) {
      shown = await step(setup, () => setup.mockInput.pressArrow("up"));
      const list = listOf(shown);
      expect({ k, ...list }).toEqual({
        k,
        rows: [0, 1, 2, 3, 4, 5, 6],
        cursor: `Option ${11 - k}`,
      });
    }
    for (let k = 1; k <= 10; k++) {
      shown = await step(setup, () => setup.mockInput.pressArrow("down"));
      const list = listOf(shown);
      expect({ k, ...list }).toEqual({ k, rows: [0, 1, 2, 3, 4, 5, 6], cursor: `Option ${1 + k}` });
    }
  });

  test("with little room on both sides, it takes what there is below and scrolls", async () => {
    const { setup, frame } = await openLow(2, 5, 10);
    expect(unbarred(frame).slice(0, 6)).toEqual([
      "field 1",
      "field 2",
      "Option 11         ▾",
      "  Option 10",
      `${CURSOR} Option 11`,
      "footer",
    ]);
    const shown = await step(setup, () => setup.mockInput.pressArrow("up"));
    const moved = await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(listOf(shown)).toEqual({ rows: [3, 4], cursor: "Option 10" });
    expect(listOf(moved)).toEqual({ rows: [3, 4], cursor: "Option 9" });
  });

  test("a resize while it is open places it again, the cursor's row in view", async () => {
    const { setup, frame } = await openLow(7, "grow", 16);
    expect(listOf(frame)).toEqual({ rows: [8, 9, 10, 11, 12, 13, 14], cursor: "Option 11" });
    const shown = await settle(setup, () => setup.resize(40, 11));
    expect(listOf(shown)).toEqual({ rows: [0, 1, 2, 3, 4, 5, 6], cursor: "Option 11" });
    expect(lineWith(shown, "▾")).toBe("Option 11         ▾");
  });

  test("a click on a row placed over a field chooses it, and the field gets nothing", async () => {
    const { setup, frame } = await openLow(7, 10, 12);
    const row = rowOf(unbarred(frame).join("\n"), "  Option 8");
    expect(row).toBe(3);
    const shown = await settle(setup, () => setup.mockMouse.click(4, row));
    expect(low.values).toEqual(["option 8"]);
    expect(low.clicks).toEqual([]);
    expect(unbarred(shown).slice(2, 9)).toEqual([
      "field 3",
      "field 4",
      "field 5",
      "field 6",
      "field 7",
      "Option 8          ▾",
      "field after",
    ]);
  });

  test("in a scrollbox, a wheel scroll while it is open keeps the list against the select", async () => {
    low.values = [];
    const setup = await mount(inKit(<ScrolledSelect />), { height: 12 });
    await settle(setup, () => scroller.current?.scrollTo(21));
    const opened = await settle(setup, () => setup.mockInput.pressEnter());
    const at = rowOf(opened, "▾");
    expect(at).toBe(9);
    expect(listOf(opened)).toEqual({ rows: [0, 1, 2, 3, 4, 5, 6, 7, 8], cursor: "Option 11" });

    const scrolled = await settle(setup, () => setup.mockMouse.scroll(4, 4, "down"));
    const moved = rowOf(scrolled, "▾");
    expect(moved).toBeLessThan(at);
    const above = Array.from({ length: moved }, (_, row) => row);
    expect(listOf(scrolled)).toEqual({ rows: above, cursor: "Option 11" });
    const up = await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(listOf(up)).toEqual({ rows: above, cursor: "Option 10" });
    expect(low.values).toEqual([]);
  });
});
