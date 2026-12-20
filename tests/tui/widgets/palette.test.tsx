import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { Palette } from "../../../src/tui/widgets/palette.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { CURSOR, columnOf, hintsOf, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const ITEMS = ["Spellchecker", "Release check", "Chain Eckert deck", "Checkout flow", "Other"];

interface Seen {
  chosen: string[];
  closes: number;
}

const texts = (item: string) => [item];

let setItems: (items: readonly string[]) => void = () => {};

/** The palette over items a test can change, in a box `height` rows tall when given. */
function Picker(props: { items: readonly string[]; seen: Seen; rows?: number; height?: number }) {
  const { seen } = props;
  const [items, change] = useState(props.items);
  setItems = change;
  const palette = (
    <Palette
      title="Pick"
      placeholder="Filter"
      empty="Nothing matches"
      items={items}
      itemKey={(item) => item}
      texts={texts}
      label={(item) => item}
      onChoose={(item) => void seen.chosen.push(item)}
      onClose={() => void seen.closes++}
      focused
      {...(props.rows === undefined ? {} : { rows: props.rows })}
    />
  );
  if (props.height === undefined) return palette;
  return (
    <box height={props.height} flexShrink={0} flexDirection="column">
      {palette}
    </box>
  );
}

async function mountPalette(
  options: { items?: readonly string[]; rows?: number; height?: number } = {},
) {
  const seen: Seen = { chosen: [], closes: 0 };
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    renderer: { width: 60, height: 30, clock },
    children: (
      <Picker
        items={options.items ?? ITEMS}
        seen={seen}
        {...(options.rows === undefined ? {} : { rows: options.rows })}
        {...(options.height === undefined ? {} : { height: options.height })}
      />
    ),
  });
  await step(harness.setup);
  return { ...harness, seen, clock };
}

/** The list's rows in order under the field, the cursor's marked with `CURSOR`. */
function rowsOf(frame: string): string[] {
  const all = lines(frame);
  const top = all.findIndex((line) => line.includes("─Pick"));
  const bottom = all.findIndex((line, index) => index > top && line.startsWith("└"));
  return all
    .slice(top + 2, bottom)
    .map((line) => line.replace(/^│/, "").replace(/│$/, "").trim())
    .filter((line) => line !== "");
}

describe("the palette", () => {
  test("lists every item in order under an empty filter, the cursor on the first", async () => {
    const { setup } = await mountPalette();
    const frame = setup.captureCharFrame();
    const field = rowOf(frame, "Filter");
    expect(lines(frame)[field + 1]?.replace(/[│ ]/g, "")).toBe("");
    expect(lines(frame)[field + 2]).toContain(`${CURSOR} Spellchecker`);
    expect(rowsOf(frame)).toEqual([
      `${CURSOR} Spellchecker`,
      "Release check",
      "Chain Eckert deck",
      "Checkout flow",
      "Other",
    ]);
  });

  test("typing filters and ranks: prefix, word start, substring, then runs of letters at word starts", async () => {
    const { setup } = await mountPalette();
    const frame = await step(setup, () => setup.mockInput.typeText("check"));
    expect(rowsOf(frame)).toEqual([
      `${CURSOR} Checkout flow`,
      "Release check",
      "Spellchecker",
      "Chain Eckert deck",
    ]);
  });

  test("up and down move the cursor while the field keeps focus, and a new filter puts it on the best match", async () => {
    const { setup } = await mountPalette();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    let frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(rowsOf(frame)[2]).toBe(`${CURSOR} Chain Eckert deck`);
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    frame = await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(rowsOf(frame)[1]).toBe(`${CURSOR} Release check`);
    // Release check still matches "c", but only by a word start, behind the prefix matches.
    frame = await step(setup, () => setup.mockInput.typeText("c"));
    expect(rowsOf(frame)).toEqual([
      `${CURSOR} Chain Eckert deck`,
      "Checkout flow",
      "Release check",
      "Spellchecker",
    ]);
  });

  test("page down and page up move by the rows on show", async () => {
    const items = Array.from({ length: 20 }, (_, index) => `item ${index + 1}`);
    const { setup } = await mountPalette({ items, rows: 5 });
    let frame = await step(setup, () => setup.mockInput.pressKey("\x1b[6~"));
    expect(lineWith(frame, CURSOR)).toContain("item 6");
    frame = await step(setup, () => setup.mockInput.pressKey("\x1b[5~"));
    expect(lineWith(frame, CURSOR)).toContain("item 1");
  });

  test("page down moves by the rows the list is laid out with when the palette is clipped", async () => {
    const items = Array.from({ length: 30 }, (_, index) => `item ${index + 1}`);
    // Two border rows, the field and the row under it leave three rows of the twelve for the list.
    const { setup } = await mountPalette({ items, height: 7 });
    const shown = rowsOf(setup.captureCharFrame());
    expect(shown).toHaveLength(3);
    expect(shown.at(-1)).toStartWith("item 3");
    const frame = await step(setup, () => setup.mockInput.pressKey("\x1b[6~"));
    expect(lineWith(frame, CURSOR)).toContain("item 4");
  });

  test("a cursor item that leaves the items leaves the cursor on a row that enter chooses", async () => {
    const { setup, seen } = await mountPalette();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    let frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(rowsOf(frame)[2]).toBe(`${CURSOR} Chain Eckert deck`);
    frame = await step(setup, () => setItems(ITEMS.filter((item) => item !== "Chain Eckert deck")));
    const marked = rowsOf(frame).find((row) => row.startsWith(CURSOR));
    expect(marked).toBeDefined();
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.chosen.map((item) => `${CURSOR} ${item}`)).toEqual([marked as string]);
  });

  test("left, right, home and end reach the field", async () => {
    const { setup } = await mountPalette();
    await step(setup, () => setup.mockInput.typeText("ab"));
    await step(setup, () => setup.mockInput.pressArrow("left"));
    let frame = await step(setup, () => setup.mockInput.typeText("x"));
    lineWith(frame, "axb");
    await step(setup, () => setup.mockInput.pressKey("HOME"));
    frame = await step(setup, () => setup.mockInput.typeText("y"));
    lineWith(frame, "yaxb");
    await step(setup, () => setup.mockInput.pressKey("END"));
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    frame = await step(setup, () => setup.mockInput.typeText("z"));
    lineWith(frame, "yaxbz");
  });

  test("enter chooses the item under the cursor", async () => {
    const { setup, seen } = await mountPalette();
    await step(setup, () => setup.mockInput.typeText("deck"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.chosen).toEqual(["Chain Eckert deck"]);
  });

  test("a click on a row chooses it, and the field keeps focus", async () => {
    const { setup, seen } = await mountPalette();
    const frame = setup.captureCharFrame();
    await step(setup, () =>
      setup.mockMouse.click(
        columnOf(lineWith(frame, "Chain Eckert deck"), "Chain Eckert deck"),
        rowOf(frame, "Chain Eckert deck"),
      ),
    );
    expect(seen.chosen).toEqual(["Chain Eckert deck"]);
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
  });

  test("a click below the last row, or on the empty text, chooses nothing", async () => {
    const { setup, seen } = await mountPalette();
    // The list keeps a row for each item, so one match leaves blank rows inside it.
    let frame = await step(setup, () => setup.mockInput.typeText("deck"));
    expect(rowsOf(frame)).toEqual([`${CURSOR} Chain Eckert deck`]);
    const below = rowOf(frame, "Chain Eckert deck") + 1;
    expect(lines(frame)[below]).toMatch(/^│ +│/);
    await step(setup, () => setup.mockMouse.click(10, below));
    frame = await step(setup, () => setup.mockInput.typeText("zzz"));
    await step(setup, () =>
      setup.mockMouse.click(
        columnOf(lineWith(frame, "Nothing matches"), "Nothing"),
        rowOf(frame, "Nothing matches"),
      ),
    );
    expect(seen.chosen).toEqual([]);
  });

  test("with nothing matching, it shows the empty text and enter chooses nothing", async () => {
    const { setup, seen } = await mountPalette();
    const frame = await step(setup, () => setup.mockInput.typeText("zzz"));
    expect(frame).toContain("Nothing matches");
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.chosen).toEqual([]);
  });

  test("escape closes", async () => {
    const { setup, seen, clock } = await mountPalette();
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(seen.closes).toBe(1);
  });

  test("letters typed in it run no command, and the footer shows its keys", async () => {
    const { setup, ran, keymap } = await mountPalette();
    const frame = await step(setup, () => setup.mockInput.typeText("q?"));
    expect(ran).toEqual([]);
    lineWith(frame, "q?");
    expect(hintsOf(keymap)).toEqual([
      "↑↓ Move",
      "enter Choose",
      "esc Close",
      "ctrl+c Copy",
      "ctrl+x Cut",
      "ctrl+v Paste",
    ]);
  });
});

interface PickSeen {
  picked: readonly string[];
  closes: number;
}

/** A palette that picks several, the last one picked first, and ranks by its own rule. */
function SeveralPicker(props: {
  seen: PickSeen;
  refuse: string;
  picked: readonly string[];
  items: readonly string[];
}) {
  const { seen, refuse } = props;
  const [picked, setPicked] = useState(props.picked);
  return (
    <Palette
      title="Pick"
      picked={picked}
      placeholder="Filter"
      empty="Nothing matches"
      items={props.items}
      itemKey={(item) => item}
      rank={(query, items) => items.filter((item) => item.toLowerCase().endsWith(query))}
      renderItem={(item) => <Line grow>{picked.includes(item) ? `x ${item}` : item}</Line>}
      onToggle={(item) => {
        if (item === refuse) return false;
        const was = seen.picked;
        const next = was.includes(item) ? was.filter((each) => each !== item) : [item, ...was];
        seen.picked = next;
        setPicked(next);
        return true;
      }}
      onClose={() => void seen.closes++}
      focused
    />
  );
}

async function mountSeveral(
  options: { refuse?: string; picked?: readonly string[]; items?: readonly string[] } = {},
) {
  const { refuse = "", picked = [], items = ITEMS } = options;
  const seen: PickSeen = { picked, closes: 0 };
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    renderer: { width: 60, height: 30, clock },
    children: <SeveralPicker seen={seen} refuse={refuse} picked={picked} items={items} />,
  });
  const { setup } = harness;
  await step(setup);
  const enter = () => step(setup, () => setup.mockInput.pressEnter());
  const down = () => step(setup, () => setup.mockInput.pressArrow("down"));
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const clickRow = (text: string) => {
    const frame = setup.captureCharFrame();
    return step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, text), text), rowOf(frame, text)),
    );
  };
  return { ...harness, seen, clock, enter, down, type, clickRow };
}

describe("a palette that picks several", () => {
  test("ranks with its own rule", async () => {
    const { type } = await mountSeveral();
    expect(rowsOf(await type("eck"))).toEqual([`${CURSOR} Release check`, "Chain Eckert deck"]);
  });

  test("enter moves the item to the top and the cursor to the next one, so a run of them picks on", async () => {
    const { down, enter, seen } = await mountSeveral();
    await down();
    expect(rowsOf(await enter())).toEqual([
      "x Release check",
      "Spellchecker",
      `${CURSOR} Chain Eckert deck`,
      "Checkout flow",
      "Other",
    ]);
    expect(rowsOf(await enter())).toEqual([
      "x Chain Eckert deck",
      "x Release check",
      "Spellchecker",
      `${CURSOR} Checkout flow`,
      "Other",
    ]);
    expect(seen).toEqual({ picked: ["Chain Eckert deck", "Release check"], closes: 0 });
  });

  test("enter on a picked item drops it back to its place", async () => {
    const { setup, enter } = await mountSeveral({ picked: ["Other", "Release check"] });
    expect(rowsOf(setup.captureCharFrame())[2]).toBe(`${CURSOR} Spellchecker`);
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(rowsOf(await enter())).toEqual([
      `${CURSOR} x Other`,
      "Spellchecker",
      "Release check",
      "Chain Eckert deck",
      "Checkout flow",
    ]);
  });

  test("the picked items stay on top under a filter they do not match, which puts the cursor below them", async () => {
    const { type, enter, seen } = await mountSeveral({ picked: ["Other", "Release check"] });
    expect(rowsOf(await type("eck"))).toEqual([
      "x Other",
      "x Release check",
      `${CURSOR} Chain Eckert deck`,
    ]);
    await enter();
    expect(seen.picked).toEqual(["Chain Eckert deck", "Other", "Release check"]);
  });

  test("a filter that matches only a picked item puts the cursor on it, and enter twice leaves it picked", async () => {
    const { type, enter, seen } = await mountSeveral({ picked: ["Checkout flow", "Other"] });
    expect(rowsOf(await type("other"))).toEqual(["x Checkout flow", `${CURSOR} x Other`]);
    const dropped = await enter();
    expect(seen.picked).toEqual(["Checkout flow"]);
    expect(rowsOf(dropped)).toEqual(["x Checkout flow", `${CURSOR} Other`]);
    await enter();
    expect(seen.picked).toEqual(["Other", "Checkout flow"]);
  });

  test("with nothing matching, enter toggles nothing", async () => {
    const { type, enter, seen } = await mountSeveral({ picked: ["Other"] });
    expect(rowsOf(await type("zzz"))).toEqual(["x Other", "Nothing matches"]);
    await enter();
    expect(seen.picked).toEqual(["Other"]);
  });

  test("an item picked far down a list that scrolls shows at the top, with the rows around the cursor", async () => {
    const items = Array.from({ length: 40 }, (_, index) => `item ${index + 1}.`);
    const { setup, down, enter } = await mountSeveral({ items });
    for (let i = 0; i < 24; i++) await down();
    await enter();
    const rows = rowsOf(await step(setup));
    expect(rows[0]).toStartWith("x item 25.");
    expect(rows.some((row) => row.startsWith(`${CURSOR} item 26.`))).toBe(true);
    for (let i = 0; i < 5; i++) await enter();
    const full = rowsOf(setup.captureCharFrame());
    expect(full).toHaveLength(12);
    expect(full.filter((row) => row.startsWith("x "))).toHaveLength(4);
    expect(full[0]).toStartWith("x item 30.");
    expect(full.some((row) => row.startsWith(`${CURSOR} item 31.`))).toBe(true);
  });

  test("a new pick shows at the top of a picked section that was scrolled down", async () => {
    const items = Array.from({ length: 40 }, (_, index) => `item ${index + 1}.`);
    const { setup, down, enter } = await mountSeveral({ items, picked: items.slice(0, 6) });
    // Up from the first of the others is the last of the picked.
    let frame = await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(rowsOf(frame)[3]).toStartWith(`${CURSOR} x item 6.`);
    await down();
    frame = await enter();
    expect(rowsOf(frame)[0]).toStartWith("x item 7.");
  });

  test("keys that come before the next render act on where the last one left the cursor", async () => {
    const { setup, seen } = await mountSeveral();
    await step(setup, () => {
      setup.mockInput.pressEnter();
      setup.mockInput.pressEnter();
      setup.mockInput.pressArrow("down");
      setup.mockInput.pressEnter();
    });
    expect(seen.picked).toEqual(["Checkout flow", "Release check", "Spellchecker"]);
  });

  test("dropping a picked item the filter does not match leaves the cursor among the picked", async () => {
    const { setup, type, enter } = await mountSeveral({ picked: ["Spellchecker", "Other"] });
    await type("deck");
    for (let i = 0; i < 2; i++) await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(rowsOf(await enter())).toEqual([`${CURSOR} x Other`, "Chain Eckert deck"]);
  });

  test("page down moves by the rows the others have beside the picked ones", async () => {
    const items = Array.from({ length: 40 }, (_, index) => `item ${index + 1}.`);
    const { setup } = await mountSeveral({ items, picked: items.slice(0, 4) });
    const frame = await step(setup, () => setup.mockInput.pressKey("\x1b[6~"));
    expect(lineWith(frame, CURSOR)).toContain("item 13.");
  });

  test("with every item picked, a filter that matches nothing says so", async () => {
    const { type } = await mountSeveral({ picked: ITEMS });
    expect(await type("zzz")).toContain("Nothing matches");
  });

  test("with every item picked they take every row", async () => {
    const { setup } = await mountSeveral({ picked: ITEMS });
    expect(rowsOf(setup.captureCharFrame())).toEqual([
      `${CURSOR} x ${ITEMS[0]}`,
      ...ITEMS.slice(1).map((item) => `x ${item}`),
    ]);
  });

  test("a click toggles the item it lands on, and the field keeps focus; one it refuses is left alone", async () => {
    const { setup, clickRow, seen } = await mountSeveral({ refuse: "Release check" });
    expect(rowsOf(await clickRow("Chain Eckert deck"))[0]).toBe("x Chain Eckert deck");
    const refused = await clickRow("Release check");
    expect(rowsOf(refused)).toContain(`${CURSOR} Release check`);
    expect(seen.picked).toEqual(["Chain Eckert deck"]);
    await clickRow("Chain Eckert deck");
    expect(seen).toEqual({ picked: [], closes: 0 });
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
  });

  test("tab toggles as enter does, and escape closes", async () => {
    const { setup, seen, clock } = await mountSeveral();
    await step(setup, () => setup.mockInput.pressTab());
    expect(seen.picked).toEqual(["Spellchecker"]);
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(seen.closes).toBe(1);
  });

  test("a palette takes exactly one of onChoose and onToggle", () => {
    const common = { title: "Pick", items: ITEMS, itemKey: (item: string) => item, texts };
    const both = () => (
      // @ts-expect-error: enter either chooses the item under the cursor or toggles it, not both.
      <Palette {...common} onChoose={() => {}} onToggle={() => true} onClose={() => {}} />
    );
    const neither = () => (
      // @ts-expect-error: enter has to do something.
      <Palette {...common} onClose={() => {}} />
    );
    expect([both, neither].map((draw) => typeof draw)).toEqual(["function", "function"]);
  });

  test("the footer shows enter as Toggle and escape as Done, where a palette that chooses one shows Choose and Close", async () => {
    const { setup } = await mountSeveral();
    expect(footerOf(setup.captureCharFrame())).toStartWith("↑↓ Move  enter Toggle  esc Done");
    const plain = await mountPalette();
    expect(footerOf(plain.setup.captureCharFrame())).toStartWith(
      "↑↓ Move  enter Choose  esc Close",
    );
  });
});
