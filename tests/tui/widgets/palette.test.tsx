import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { Palette } from "../../../src/tui/widgets/palette.tsx";
import { footerOf, mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { CURSOR, columnOf, hintsOf, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const ITEMS = ["Spellchecker", "Release check", "Chain Eckert deck", "Checkout flow", "Other"];

interface Seen {
  chosen: string[];
  cancels: number;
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
      onCancel={() => void seen.cancels++}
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
  const seen: Seen = { chosen: [], cancels: 0 };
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

  test("escape cancels", async () => {
    const { setup, seen, clock } = await mountPalette();
    setup.mockInput.pressEscape();
    await step(setup, () => clock.advance(20));
    expect(seen.cancels).toBe(1);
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
  toggled: string[];
  /** The item under the cursor at each confirm. */
  confirms: (string | undefined)[];
}

let setLeading: (leading: readonly string[]) => void = () => {};

/** A palette that picks several: `tab` toggles, `enter` confirms, and it ranks by its own rule. */
function SeveralPicker(props: { seen: PickSeen; refuse: string; leading: readonly string[] }) {
  const { seen, refuse } = props;
  const [leading, change] = useState(props.leading);
  setLeading = change;
  return (
    <Palette
      title="Pick"
      leading={leading}
      placeholder="Filter"
      empty="Nothing matches"
      items={ITEMS}
      itemKey={(item) => item}
      rank={(query, items) => items.filter((item) => item.toLowerCase().endsWith(query))}
      label={(item) => item}
      onToggle={(item) => {
        if (item === refuse) return false;
        seen.toggled.push(item);
        return true;
      }}
      onConfirm={(under) => void seen.confirms.push(under)}
      onCancel={() => {}}
      focused
    />
  );
}

async function mountSeveral(refuse = "", leading: readonly string[] = []) {
  const seen: PickSeen = { toggled: [], confirms: [] };
  const harness = await mountApp(mount, {
    renderer: { width: 60, height: 30, clock: new ManualClock() },
    children: <SeveralPicker seen={seen} refuse={refuse} leading={leading} />,
  });
  await step(harness.setup);
  return { ...harness, seen };
}

describe("a palette that picks several", () => {
  test("ranks with its own rule", async () => {
    const { setup } = await mountSeveral();
    const frame = await step(setup, () => setup.mockInput.typeText("eck"));
    expect(rowsOf(frame)).toEqual([`${CURSOR} Release check`, "Chain Eckert deck"]);
  });

  test("tab toggles the item under the cursor; one it refuses is left alone", async () => {
    const { setup, seen } = await mountSeveral("Release check");
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressTab());
    expect(seen.toggled).toEqual(["Spellchecker", "Chain Eckert deck"]);
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
  });

  test("a click on a row puts the cursor there and toggles it; one it refuses is left alone", async () => {
    const { setup, seen } = await mountSeveral("Release check");
    const clickRow = (text: string) => {
      const frame = setup.captureCharFrame();
      return step(setup, () =>
        setup.mockMouse.click(columnOf(lineWith(frame, text), text), rowOf(frame, text)),
      );
    };
    let frame = await clickRow("Chain Eckert deck");
    expect(seen.toggled).toEqual(["Chain Eckert deck"]);
    expect(rowsOf(frame)[2]).toBe(`${CURSOR} Chain Eckert deck`);
    await clickRow("Chain Eckert deck");
    frame = await clickRow("Release check");
    expect(seen.toggled).toEqual(["Chain Eckert deck", "Chain Eckert deck"]);
    expect(rowsOf(frame)[1]).toBe(`${CURSOR} Release check`);
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    expect(seen.confirms).toEqual([]);
  });

  test("enter confirms whatever the cursor is on, given the item under it, with nothing matching too", async () => {
    const { setup, seen } = await mountSeveral();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.typeText("zzz"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.confirms).toEqual(["Release check", undefined]);
  });

  test("the leading items come first in the items' order, and first among equal matches", async () => {
    const { setup } = await mountSeveral("", ["Checkout flow", "Chain Eckert deck"]);
    expect(rowsOf(setup.captureCharFrame())).toEqual([
      `${CURSOR} Chain Eckert deck`,
      "Checkout flow",
      "Spellchecker",
      "Release check",
      "Other",
    ]);
    const filtered = await step(setup, () => setup.mockInput.typeText("k"));
    expect(rowsOf(filtered)).toEqual([`${CURSOR} Chain Eckert deck`, "Release check"]);
  });

  test("the leading items are read as it opens, so the rows stay put after", async () => {
    const { setup } = await mountSeveral("", ["Other"]);
    const frame = await step(setup, () => setLeading(["Chain Eckert deck"]));
    expect(rowsOf(frame)[0]).toBe(`${CURSOR} Other`);
    expect(rowsOf(frame)[3]).toBe("Chain Eckert deck");
  });

  test("a palette takes exactly one of onChoose and onConfirm", () => {
    const common = { title: "Pick", items: ITEMS, itemKey: (item: string) => item, texts };
    const both = () => (
      // @ts-expect-error: enter either chooses the item under the cursor or confirms, not both.
      <Palette {...common} onChoose={() => {}} onConfirm={() => {}} onCancel={() => {}} />
    );
    const neither = () => (
      // @ts-expect-error: enter has to do something.
      <Palette {...common} onCancel={() => {}} />
    );
    expect([both, neither].map((draw) => typeof draw)).toEqual(["function", "function"]);
  });

  test("the footer shows the toggle and enter as Done, where a palette that chooses one shows no toggle and Choose", async () => {
    const { keymap, setup } = await mountSeveral();
    expect(hintsOf(keymap)).toContain("tab Toggle");
    expect(footerOf(setup.captureCharFrame())).toStartWith("↑↓ Move  enter Done  tab Toggle");
    const plain = await mountPalette();
    expect(hintsOf(plain.keymap)).not.toContain("tab Toggle");
    expect(footerOf(plain.setup.captureCharFrame())).toStartWith("↑↓ Move  enter Choose  esc");
  });
});
