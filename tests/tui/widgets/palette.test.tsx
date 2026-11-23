import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { Palette } from "../../../src/tui/widgets/palette.tsx";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { hintsOf, lines, lineWith } from "./helpers.tsx";

const mount = mountPerTest();

const ITEMS = ["Spellchecker", "Release check", "Chain deck", "Checkout flow", "Other"];

interface Seen {
  chosen: string[];
  cancels: number;
}

const texts = (item: string) => [item];

async function mountPalette(options: { items?: readonly string[]; rows?: number } = {}) {
  const seen: Seen = { chosen: [], cancels: 0 };
  const clock = new ManualClock();
  const harness = await mountApp(mount, {
    renderer: { width: 60, height: 30, clock },
    children: (
      <Palette
        title="Pick"
        placeholder="Filter"
        empty="Nothing matches"
        items={options.items ?? ITEMS}
        itemKey={(item) => item}
        texts={texts}
        label={(item) => item}
        onChoose={(item) => void seen.chosen.push(item)}
        onCancel={() => void seen.cancels++}
        focused
        {...(options.rows === undefined ? {} : { rows: options.rows })}
      />
    ),
  });
  await step(harness.setup);
  return { ...harness, seen, clock };
}

/** The list's rows in order under the field, the cursor's marked with `›`. */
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
    expect(lineWith(frame, "Filter")).toContain("Filter");
    expect(rowsOf(frame)).toEqual([
      "› Spellchecker",
      "Release check",
      "Chain deck",
      "Checkout flow",
      "Other",
    ]);
  });

  test("typing filters and ranks: prefix, word start, substring, then letters in order", async () => {
    const { setup } = await mountPalette();
    const frame = await step(setup, () => setup.mockInput.typeText("check"));
    expect(rowsOf(frame)).toEqual([
      "› Checkout flow",
      "Release check",
      "Spellchecker",
      "Chain deck",
    ]);
  });

  test("up and down move the cursor while the field keeps focus, and a new filter puts it on the best match", async () => {
    const { setup } = await mountPalette();
    await step(setup, () => setup.mockInput.pressArrow("down"));
    let frame = await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(rowsOf(frame)[2]).toBe("› Chain deck");
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    frame = await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(rowsOf(frame)[1]).toBe("› Release check");
    frame = await step(setup, () => setup.mockInput.typeText("o"));
    expect(rowsOf(frame)[0]).toBe("› Other");
  });

  test("page down and page up move by the rows on show", async () => {
    const items = Array.from({ length: 20 }, (_, index) => `item ${index + 1}`);
    const { setup } = await mountPalette({ items, rows: 5 });
    let frame = await step(setup, () => setup.mockInput.pressKey("\x1b[6~"));
    expect(lineWith(frame, "›")).toContain("item 6");
    frame = await step(setup, () => setup.mockInput.pressKey("\x1b[5~"));
    expect(lineWith(frame, "›")).toContain("item 1");
  });

  test("left, right, home and end reach the field", async () => {
    const { setup } = await mountPalette();
    await step(setup, () => setup.mockInput.typeText("ab"));
    await step(setup, () => setup.mockInput.pressArrow("left"));
    let frame = await step(setup, () => setup.mockInput.typeText("x"));
    expect(lineWith(frame, "axb")).toContain("axb");
    await step(setup, () => setup.mockInput.pressKey("HOME"));
    frame = await step(setup, () => setup.mockInput.typeText("y"));
    expect(lineWith(frame, "yaxb")).toContain("yaxb");
    await step(setup, () => setup.mockInput.pressKey("END"));
    await step(setup, () => setup.mockInput.pressArrow("left"));
    await step(setup, () => setup.mockInput.pressArrow("right"));
    frame = await step(setup, () => setup.mockInput.typeText("z"));
    expect(lineWith(frame, "yaxbz")).toContain("yaxbz");
  });

  test("enter chooses the item under the cursor", async () => {
    const { setup, seen } = await mountPalette();
    await step(setup, () => setup.mockInput.typeText("deck"));
    await step(setup, () => setup.mockInput.pressEnter());
    expect(seen.chosen).toEqual(["Chain deck"]);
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
    expect(lineWith(frame, "q?")).toContain("q?");
    expect(hintsOf(keymap)).toEqual([
      "ctrl+c Copy",
      "ctrl+x Cut",
      "ctrl+v Paste",
      "up Up",
      "down Down",
      "pageup Page up",
      "pagedown Page down",
      "enter Choose",
      "escape Close",
    ]);
  });
});
