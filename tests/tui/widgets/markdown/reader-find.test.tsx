import { describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { useSyncExternalStore } from "react";
import {
  SEARCH_ACTIVE_HIGHLIGHT,
  SEARCH_MATCH_HIGHLIGHT,
} from "../../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../../src/core/markdown/segments.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import { segmentRangesToColumns } from "../../../../src/tui/widgets/markdown/highlights.ts";
import { Reader } from "../../../../src/tui/widgets/markdown/reader.tsx";
import { WithCommands } from "../../commands/harness.tsx";
import { DARK_LOOK, mountPerTest, step, withLook } from "../../render.ts";
import { cellColours, cellOf, lines } from "../helpers.tsx";
import {
  mountReader,
  READER_SIZE,
  shownRows,
  ThreadedReader,
  threadOn,
  threadStore,
} from "./reader-helpers.tsx";

const mount = mountPerTest();

const {
  searchMatch,
  searchActive,
  commentHighlight,
  commentActive,
  background,
  caret,
  syntaxKeyword,
  syntaxNumber,
  warning,
} = DARK.colours;

/** Colours of `text` on the first frame row containing `rowMatch` (skipping borders/find box). */
function coloursOnRow(
  setup: Parameters<typeof cellOf>[0],
  rowMatch: string,
  text: string,
): { char: string; fg: string; bg: string }[] {
  const frame = setup.captureCharFrame();
  const row = lines(frame).findIndex((line) => line.includes(rowMatch));
  if (row < 0) throw new Error(`no row holds ${JSON.stringify(rowMatch)}:\n${frame}`);
  const line = lines(frame)[row] ?? "";
  const at = line.indexOf(text);
  if (at < 0) throw new Error(`row ${row} does not hold ${JSON.stringify(text)}:\n${line}`);
  const col = Bun.stringWidth(line.slice(0, at));
  const width = Bun.stringWidth(text);
  return cellColours(setup.captureSpans(), row).slice(col, col + width);
}

function bgOnRow(setup: Parameters<typeof cellOf>[0], rowMatch: string, text: string): string[] {
  return [...new Set(coloursOnRow(setup, rowMatch, text).map((c) => c.bg))];
}

function fgOnRow(setup: Parameters<typeof cellOf>[0], rowMatch: string, text: string): string[] {
  return [...new Set(coloursOnRow(setup, rowMatch, text).map((c) => c.fg))];
}

async function typeText(setup: Parameters<typeof cellOf>[0], text: string) {
  for (const ch of text) {
    await step(setup, () => setup.mockInput.pressKey(ch));
  }
}

async function pressEscape(setup: Parameters<typeof cellOf>[0], clock: ManualClock) {
  await step(setup, () => setup.mockInput.pressEscape());
  await step(setup, () => clock.advance(20));
}

function LiveBodyReader(props: {
  readonly subscribe: (listener: () => void) => () => void;
  readonly getBody: () => string;
}) {
  const text = useSyncExternalStore(props.subscribe, props.getBody);
  return <Reader title="Live" body={text} focused />;
}

describe("in-document find in Reader", () => {
  test("ctrl+f opens the top-right box, highlights matches, steps with enter/down/up/shift+enter and closes on escape", async () => {
    const body = "Alpha one\n\nalpha two\n\nALPHA three";
    const clock = new ManualClock();
    const { setup, press } = await mountReader(mount, { body }, { width: 60, height: 14, clock });

    await press("f", { ctrl: true });
    expect(setup.captureCharFrame()).toContain("Find");
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();

    await typeText(setup, "alpha");
    const frame1 = setup.captureCharFrame();
    expect(frame1).toContain("1/3");
    expect(bgOnRow(setup, "Alpha one", "Alpha")).toEqual([searchActive]);
    expect(fgOnRow(setup, "Alpha one", "Alpha")).toEqual([background]);
    expect(bgOnRow(setup, "alpha two", "alpha")).toEqual([searchMatch]);
    expect(bgOnRow(setup, "ALPHA three", "ALPHA")).toEqual([searchMatch]);

    // Enter advances to match 2/3.
    await press("RETURN");
    expect(setup.captureCharFrame()).toContain("2/3");
    expect(bgOnRow(setup, "Alpha one", "Alpha")).toEqual([searchMatch]);
    expect(bgOnRow(setup, "alpha two", "alpha")).toEqual([searchActive]);

    // Down arrow advances to 3/3, then wraps to 1/3.
    await press("ARROW_DOWN");
    expect(setup.captureCharFrame()).toContain("3/3");
    expect(bgOnRow(setup, "ALPHA three", "ALPHA")).toEqual([searchActive]);

    await press("ARROW_DOWN");
    expect(setup.captureCharFrame()).toContain("1/3");
    expect(bgOnRow(setup, "Alpha one", "Alpha")).toEqual([searchActive]);

    // Up arrow wraps backwards to 3/3.
    await press("ARROW_UP");
    expect(setup.captureCharFrame()).toContain("3/3");
    expect(bgOnRow(setup, "ALPHA three", "ALPHA")).toEqual([searchActive]);

    // Kitty-protocol Shift+Enter also steps backwards to 2/3.
    await step(setup, () => setup.renderer.stdin.emit("data", Buffer.from("\x1b[13;2u")));
    expect(setup.captureCharFrame()).toContain("2/3");
    expect(bgOnRow(setup, "alpha two", "alpha")).toEqual([searchActive]);

    // Escape closes the box, clears highlights and blurs the editor cleanly.
    await pressEscape(setup, clock);
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(setup.captureCharFrame()).not.toContain("2/3");
    expect(bgOnRow(setup, "alpha two", "alpha")).toEqual([background]);
  });

  test("shows 0/0 in warning colour on no match and hides counter when query is cleared", async () => {
    const { setup, press } = await mountReader(
      mount,
      { body: "Hello world" },
      { width: 60, height: 12 },
    );

    await press("f", { ctrl: true });
    await typeText(setup, "zzz");
    expect(setup.captureCharFrame()).toContain("0/0");
    expect(fgOnRow(setup, "0/0", "0/0")).toEqual([warning]);

    await press("BACKSPACE");
    await press("BACKSPACE");
    await press("BACKSPACE");
    expect(setup.captureCharFrame()).not.toContain("0/0");
    expect(bgOnRow(setup, "Hello world", "Hello")).toEqual([background]);
  });

  test("scrolls to off-screen matches and keeps them clear of the top-right box", async () => {
    const linesList = Array.from({ length: 40 }, (_, i) => `Line ${i + 1} filler text`);
    linesList[30] = "Line 31 needle target";
    const clock = new ManualClock();
    const { setup, press } = await mountReader(
      mount,
      { body: linesList.join("\n\n") },
      { width: 60, height: 12, clock },
    );

    await press("f", { ctrl: true });
    await typeText(setup, "needle");
    const frame = setup.captureCharFrame();
    expect(frame).toContain("1/1");
    expect(frame).toContain("Line 31 needle target");

    // The match should not sit on viewport row 0..2 behind the 3-row floating search box.
    const rows = shownRows(frame, 10);
    const matchRow = rows.findIndex((row) => row.includes("Line 31 needle target"));
    expect(matchRow).toBeGreaterThanOrEqual(3);

    // Closing find preserves the scrolled position.
    await pressEscape(setup, clock);
    expect(setup.captureCharFrame()).toContain("Line 31 needle target");
  });

  test("preserves syntax fg on searchMatch and uses background fg on searchActive in code blocks", async () => {
    const body = "```ts\nconst answer = 42;\nconst other = 99;\n```";
    const { setup, press } = await mountReader(mount, { body }, { width: 60, height: 12 });

    await press("f", { ctrl: true });
    await typeText(setup, "const");
    expect(setup.captureCharFrame()).toContain("1/2");

    const first = coloursOnRow(setup, "answer", "const").map((c) => `${c.fg} ${c.bg}`);
    const second = coloursOnRow(setup, "other", "const").map((c) => `${c.fg} ${c.bg}`);
    expect([...new Set(first)]).toEqual([`${background} ${searchActive}`]);
    expect([...new Set(second)]).toEqual([`${syntaxKeyword} ${searchMatch}`]);

    // Numbers outside matches keep syntaxNumber fg.
    expect(fgOnRow(setup, "answer", "42")).toEqual([syntaxNumber]);
  });

  test("search highlights take precedence over comment threads, while caret takes precedence over search", async () => {
    const body = "Alpha beta gamma delta.";
    const clock = new ManualClock();
    const store = threadStore({
      threads: [threadOn(1, body, "Alpha beta gamma")],
      activeThreadId: 1,
    });
    const setup = await mount(
      withLook(
        <WithCommands>
          <ThreadedReader body={body} store={store} onComment={() => {}} />
        </WithCommands>,
        DARK_LOOK,
      ),
      { ...READER_SIZE, width: 60, height: 12, clock },
    );
    await step(setup);
    expect(bgOnRow(setup, "Alpha beta", "beta")).toEqual([commentActive]);

    // Open find and match "beta": searchActive overrides commentActive.
    await step(setup, () => setup.mockInput.pressKey("f", { ctrl: true }));
    await typeText(setup, "beta");
    expect(bgOnRow(setup, "Alpha beta", "beta")).toEqual([searchActive]);
    expect(bgOnRow(setup, "Alpha beta", "Alpha")).toEqual([commentActive]);

    // Click reader body (2-state: find stays visible & unfocused), then enter select mode (`v`).
    const at = cellOf(setup, "Alpha");
    await step(setup, () => setup.mockMouse.click(at.x, at.y));
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(setup.captureCharFrame()).toContain("1/1");
    expect(bgOnRow(setup, "Alpha beta", "beta")).toEqual([searchActive]);

    await step(setup, () => setup.mockInput.pressKey("v"));
    // Caret starts at "A" of "Alpha beta".
    expect(coloursOnRow(setup, "Alpha beta", "A")[0]?.bg).toBe(caret);

    // First Escape exits select mode while keeping find open.
    await pressEscape(setup, clock);
    expect(setup.captureCharFrame()).toContain("1/1");
    expect(bgOnRow(setup, "Alpha beta", "beta")).toEqual([searchActive]);

    // Second Escape closes find and restores commentActive highlight.
    await pressEscape(setup, clock);
    expect(setup.captureCharFrame()).not.toContain("1/1");
    expect(bgOnRow(setup, "Alpha beta", "beta")).toEqual([commentActive]);
    expect(bgOnRow(setup, "Alpha beta", "Alpha")).toEqual([commentActive]);
    expect(commentHighlight).not.toBe(searchMatch);
  });

  test("auto-expands closed details and switches inactive tabs when jumping to hidden matches", async () => {
    const body = [
      "Intro paragraph.",
      "",
      "::: details Secret section",
      "Hidden needle inside details.",
      ":::",
      "",
      "::: tabs",
      "::: tab First",
      "Nothing here.",
      ":::",
      "::: tab Second",
      "Hidden needle inside second tab.",
      ":::",
      ":::",
    ].join("\n");
    const { setup, press } = await mountReader(mount, { body }, { width: 64, height: 16 });

    expect(setup.captureCharFrame()).not.toContain("Hidden needle inside details.");
    expect(setup.captureCharFrame()).not.toContain("Hidden needle inside second tab.");

    await press("f", { ctrl: true });
    await typeText(setup, "needle");
    // First match auto-expands the closed details block.
    const frame1 = setup.captureCharFrame();
    expect(frame1).toContain("1/2");
    expect(frame1).toContain("Hidden needle inside details.");

    // Next match switches to the Second tab.
    await press("RETURN");
    const frame2 = setup.captureCharFrame();
    expect(frame2).toContain("2/2");
    expect(frame2).toContain("Hidden needle inside second tab.");
  });

  test("does not flip rendered mermaid diagrams into raw source when searching", async () => {
    const body = ["```mermaid", "flowchart LR", "  Alpha --> Beta", "```", "", "Alpha prose."].join(
      "\n",
    );
    const { setup, press } = await mountReader(mount, { body }, { width: 64, height: 18 });

    await press("f", { ctrl: true });
    await typeText(setup, "Alpha");
    // Only the prose occurrence is counted; the rendered diagram stays a diagram.
    const frame = setup.captureCharFrame();
    expect(frame).toContain("1/1");
    expect(frame).not.toContain("flowchart LR");
  });

  test("stays visible when clicking reader body, re-focuses on ctrl+f or click, and closes on escape", async () => {
    const body = "First target\n\nSecond target";
    const clock = new ManualClock();
    const { setup, press } = await mountReader(mount, { body }, { width: 60, height: 12, clock });

    await press("f", { ctrl: true });
    await typeText(setup, "target");
    expect(setup.captureCharFrame()).toContain("1/2");
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();

    // Clicking the document unfocuses the find input while keeping the bar and highlights visible.
    const at = cellOf(setup, "First");
    await step(setup, () => setup.mockMouse.click(at.x, at.y));
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(setup.captureCharFrame()).toContain("1/2");
    expect(bgOnRow(setup, "First target", "target")).toEqual([searchActive]);
    expect(bgOnRow(setup, "Second target", "target")).toEqual([searchMatch]);

    // Pressing ctrl+f re-focuses the input with the query preserved.
    await press("f", { ctrl: true });
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    expect(setup.captureCharFrame()).toContain("1/2");
    await press("RETURN");
    expect(setup.captureCharFrame()).toContain("2/2");

    // Clicking back to the reader, then pressing Escape closes find cleanly.
    await step(setup, () => setup.mockMouse.click(at.x, at.y));
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    await pressEscape(setup, clock);
    expect(setup.captureCharFrame()).not.toContain("2/2");
    expect(bgOnRow(setup, "First target", "target")).toEqual([background]);
  });

  test("does not open on an empty page", async () => {
    const { setup, press } = await mountReader(mount, { body: null }, { width: 60, height: 12 });
    await press("f", { ctrl: true });
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(setup.captureCharFrame()).not.toContain("Find");
  });

  test("collapses to a compact 1-row borderless bar on a very short fitRows reader without corrupting the frame", async () => {
    const setup = await mount(
      withLook(
        <WithCommands>
          <Reader title="Short" body="One short match line." fitRows={4} focused />
        </WithCommands>,
        DARK_LOOK,
      ),
      { ...READER_SIZE, width: 60, height: 10 },
    );
    await step(setup);
    await step(setup, () => setup.mockInput.pressKey("f", { ctrl: true }));
    await typeText(setup, "match");
    const frame = setup.captureCharFrame();
    const frameLines = lines(frame);
    expect(frame).toContain("1/1");
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    // Row 0 is the reader top border, row 1 is the single content row with the compact 1-row bar
    // (no inner box-drawing corners), and row 2 is the intact reader bottom border.
    expect(frameLines[0]).toMatch(/^┌─Short─+┐$/);
    expect(frameLines[1]).toContain("match");
    expect(frameLines[1]).toContain("1/1");
    expect(frameLines[1]).not.toContain("┌");
    expect(frameLines[1]).not.toContain("└");
    expect(frameLines[2]).toMatch(/^└─+┘$/);
  });

  test("docks the search bar at bottom-right when the active match sits behind the top-right bar, and follows manual scroll", async () => {
    const body = [
      `${"word ".repeat(8)}needle`,
      ...Array.from({ length: 16 }, (_, i) => `Filler paragraph ${i + 1}.`),
    ].join("\n\n");
    const { setup, press } = await mountReader(mount, { body }, { width: 60, height: 12 });

    await press("f", { ctrl: true });
    await typeText(setup, "needle");
    const frame = setup.captureCharFrame();
    const frameLines = lines(frame);
    expect(frame).toContain("1/1");
    // Row 1 holds the document's first line with `needle` completely visible and highlighted!
    expect(frameLines[1]).toContain("needle");
    expect(bgOnRow(setup, "needle", "needle")).toEqual([searchActive]);
    // The 3-row search bar docked to the bottom-right rows (rows 8..10 inside the 12-row box).
    expect(frameLines.findIndex((line) => line.includes("1/1"))).toBeGreaterThanOrEqual(7);

    // Click into the reader body and scroll down so the top match moves off-screen -> bar moves back to top-right.
    await step(setup, () => setup.mockMouse.click(4, 4));
    for (let i = 0; i < 4; i++) {
      await step(setup, () => setup.mockInput.pressArrow("down"));
    }
    const scrolledLines = lines(setup.captureCharFrame());
    expect(scrolledLines.findIndex((line) => line.includes("1/1"))).toBeLessThanOrEqual(3);

    // Scroll back to the top -> bar docks at bottom-right again so it stays clear of the match.
    for (let i = 0; i < 4; i++) {
      await step(setup, () => setup.mockInput.pressArrow("up"));
    }
    const backLines = lines(setup.captureCharFrame());
    expect(backLines.findIndex((line) => line.includes("1/1"))).toBeGreaterThanOrEqual(7);
  });

  test("scrolls an off-screen match into view even in a 1-row viewport", async () => {
    const body = "Line one.\n\nLine two.\n\nLine three needle.";
    const { setup, press } = await mountReader(mount, { body }, { width: 60, height: 3 });

    await press("f", { ctrl: true });
    await typeText(setup, "needle");
    const frame = setup.captureCharFrame();
    const frameLines = lines(frame);
    expect(frame).toContain("1/1");
    // Only 1 inner row (row 1): the match line must be scrolled to row 1 (not off-screen).
    expect(frameLines[1]).toContain("Line three needle.");
  });

  test("excludes matches in dropped narrow table columns from count and stays fast on thousands of dropped rows", async () => {
    // 1. 12-column table at width 32: col 12 (`zebra`) is dropped, only prose match is counted (1/1).
    const cols = Array.from({ length: 12 }, (_, i) => `C${i + 1}`);
    const row = Array.from({ length: 12 }, (_, i) => (i === 11 ? "zebra" : `v${i + 1}`));
    const table = [
      `| ${cols.join(" | ")} |`,
      `| ${cols.map(() => "---").join(" | ")} |`,
      `| ${row.join(" | ")} |`,
    ].join("\n");
    const body = `${table}\n\n${"Filler line.\n\n".repeat(12)}Prose zebra target.`;
    const { setup, press } = await mountReader(mount, { body }, { width: 32, height: 10 });

    await press("f", { ctrl: true });
    await typeText(setup, "zebra");
    const frame = setup.captureCharFrame();
    expect(frame).toContain("1/1");
    expect(frame).toContain("Prose zebra");
    expect(bgOnRow(setup, "Prose zebra", "zebra")).toEqual([searchActive]);

    // 2. 40-column × 3,000-row table at width 60 with `zebra` only in the last (dropped) column:
    // must not freeze (O(1) visibility check instead of matches × lines scan) and ends on 0/0.
    const wideCols = Array.from({ length: 40 }, (_, i) => `C${i + 1}`);
    const wideRow = `| ${Array.from({ length: 40 }, (_, i) => (i === 39 ? "zebra" : "x")).join(" | ")} |`;
    const hugeTable = [
      `| ${wideCols.join(" | ")} |`,
      `| ${wideCols.map(() => "-").join(" | ")} |`,
      ...Array.from({ length: 3000 }, () => wideRow),
    ].join("\n");
    const { setup: s2, press: p2 } = await mountReader(
      mount,
      { body: hugeTable },
      { width: 60, height: 12 },
    );
    await p2("f", { ctrl: true });
    await typeText(s2, "zebra");
    expect(s2.captureCharFrame()).toContain("0/0");

    // 3. Dropped column inside a closed details followed by a reachable match in the same details:
    // must keep the details open and land on the reachable prose match instead of restoring & skipping it.
    const cols14 = Array.from({ length: 14 }, (_, i) => `c${i}`);
    const row14 = Array.from({ length: 14 }, (_, i) => (i === 13 ? "zebra" : "x"));
    const detailsWithDropped = [
      "Intro.",
      "",
      "::: details Hidden",
      "- item",
      "",
      `  | ${cols14.join(" | ")} |`,
      `  | ${cols14.map(() => "-").join(" | ")} |`,
      `  | ${row14.join(" | ")} |`,
      "",
      "zebra prose inside",
      ":::",
    ].join("\n");
    const { setup: s3, press: p3 } = await mountReader(
      mount,
      { body: detailsWithDropped },
      { width: 60, height: 14 },
    );
    await p3("f", { ctrl: true });
    await typeText(s3, "zebra");
    const frame3 = s3.captureCharFrame();
    expect(frame3).toContain("zebra prose inside");
    expect(bgOnRow(s3, "zebra prose inside", "zebra")).toEqual([searchActive]);
  });

  test("searches a too-wide mermaid diagram inside closed details that falls back to code", async () => {
    // 35 participants × 300 messages parses cleanly as a sequence diagram, but its laid-out area
    // exceeds DIAGRAM_LIMITS.cells so DIAGRAM_VIEW falls back to drawing its source as code.
    const participants = Array.from(
      { length: 35 },
      (_, i) => `  participant P${i + 1} as LongParticipantName${i + 1}`,
    );
    const messages = Array.from(
      { length: 300 },
      (_, i) => `  P1->>P2: ${i === 0 ? "HugeNeedle" : `step ${i}`}`,
    );
    const body = [
      "Intro paragraph.",
      "",
      "::: details Oversized diagram",
      "```mermaid",
      "sequenceDiagram",
      ...participants,
      ...messages,
      "```",
      ":::",
    ].join("\n");
    const { setup, press } = await mountReader(mount, { body }, { width: 70, height: 16 });

    await press("f", { ctrl: true });
    await typeText(setup, "HugeNeedle");
    const frame = setup.captureCharFrame();
    expect(frame).toContain("1/1");
    expect(frame).toContain("HugeNeedle");
    expect(bgOnRow(setup, "P1->>P2: HugeNeedle", "HugeNeedle")).toEqual([searchActive]);
  });

  test("re-anchors and scrolls cleanly when the document refreshes while find is open", async () => {
    let body = "Intro.\n\nTarget alpha.\n\nTarget beta.";
    const listeners = new Set<() => void>();
    const setBody = (next: string) => {
      body = next;
      for (const l of listeners) l();
    };
    const subscribe = (listener: () => void) => {
      listeners.add(listener);
      return () => listeners.delete(listener);
    };
    const setup = await mount(
      withLook(
        <WithCommands>
          <LiveBodyReader subscribe={subscribe} getBody={() => body} />
        </WithCommands>,
        DARK_LOOK,
      ),
      { ...READER_SIZE, width: 60, height: 12 },
    );
    await step(setup);

    await step(setup, () => setup.mockInput.pressKey("f", { ctrl: true }));
    await typeText(setup, "target");
    expect(setup.captureCharFrame()).toContain("1/2");
    // Step to match 2/2 ("Target beta.").
    await step(setup, () => setup.mockInput.pressKey("RETURN"));
    expect(setup.captureCharFrame()).toContain("2/2");
    expect(bgOnRow(setup, "Target beta", "Target")).toEqual([searchActive]);

    // Simulate an external edit inserting many lines + another match before the active one.
    const added = `${Array.from({ length: 18 }, (_, i) => `Added line ${i + 1}.`).join("\n\n")}\n\nTarget gamma.\n\nTarget alpha.\n\nTarget beta.`;
    await step(setup, () => setBody(added));
    const after = setup.captureCharFrame();
    expect(after).toContain("3/3");
    expect(after).toContain("Target beta.");
    expect(bgOnRow(setup, "Target beta", "Target")).toEqual([searchActive]);
  });

  test("searches syntax-error/unknown mermaid fences drawn as code, and becomes searchable once a thread reveals a diagram's source", async () => {
    // 1. An unsupported mermaid kind (`classDiagram`) draws as code -> searchable immediately.
    const unknownDiagram = "```mermaid\nclassDiagram\n  class Needle\n```";
    const { setup: s1, press: p1 } = await mountReader(
      mount,
      { body: unknownDiagram },
      { width: 60, height: 12 },
    );
    await p1("f", { ctrl: true });
    await typeText(s1, "Needle");
    expect(s1.captureCharFrame()).toContain("1/1");
    expect(bgOnRow(s1, "class Needle", "Needle")).toEqual([searchActive]);

    // 2. A valid mermaid diagram starts hidden from search, then becomes searchable once a thread reveals its source.
    const validDiagram = "```mermaid\nflowchart LR\n  Alpha --> Beta\n```\n\nProse Alpha.";
    const thread = threadOn(1, validDiagram, "Alpha --> Beta");
    const store = threadStore({ threads: [thread], activeThreadId: null, revealThreadId: null });
    const s2 = await mount(
      withLook(
        <WithCommands>
          <ThreadedReader body={validDiagram} store={store} />
        </WithCommands>,
        DARK_LOOK,
      ),
      { ...READER_SIZE, width: 64, height: 16 },
    );
    await step(s2);
    await step(s2, () => s2.mockInput.pressKey("f", { ctrl: true }));
    await typeText(s2, "Alpha");
    // Before reveal: only Prose Alpha is counted (1/1).
    expect(s2.captureCharFrame()).toContain("1/1");

    // Revealing the thread switches the diagram to source -> search index updates to 2 matches!
    await step(s2, () => store.set({ activeThreadId: 1, revealThreadId: 1 }));
    expect(s2.captureCharFrame()).toContain("Alpha --> Beta");
    expect(s2.captureCharFrame()).toContain("/2");
  });

  test("supports user-configured keyBindings (e.g. rebinding reader.find to /) without blocking typing /", async () => {
    const setup = await mount(
      withLook(
        <WithCommands keyBindings={{ "reader.find": ["/"] }}>
          <Reader title="Paths" body="Check src/core/search.ts today." focused />
        </WithCommands>,
        DARK_LOOK,
      ),
      { ...READER_SIZE, width: 60, height: 12 },
    );
    await step(setup);

    // `/` opens find via the user's custom keybinding.
    await step(setup, () => setup.mockInput.pressKey("/"));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();

    // Typing `/` inside the find box searches for `/` literally.
    await typeText(setup, "src/core");
    expect(setup.captureCharFrame()).toContain("1/1");
    expect(bgOnRow(setup, "Check src/core", "src/core")).toEqual([searchActive]);
  });
});

describe("segmentRangesToColumns", () => {
  test("converts ASCII ranges in O(1) and skips empty ranges", () => {
    const [seg] = segmentsOf(parsePage("alpha beta alpha"));
    if (seg === undefined) throw new Error("missing segment");
    expect(
      segmentRangesToColumns(seg, [
        { start: 0, end: 5, id: SEARCH_ACTIVE_HIGHLIGHT },
        { start: 6, end: 6, id: SEARCH_MATCH_HIGHLIGHT },
        { start: 11, end: 16, id: SEARCH_MATCH_HIGHLIGHT },
      ]),
    ).toEqual([
      { colStart: 0, colEnd: 5, id: SEARCH_ACTIVE_HIGHLIGHT },
      { colStart: 11, colEnd: 16, id: SEARCH_MATCH_HIGHLIGHT },
    ]);
  });

  test("expands tabs to 4 columns in code segments", () => {
    const [seg] = segmentsOf(parsePage("```ts\n\tconst x = 1;\n```"));
    if (seg === undefined) throw new Error("missing segment");
    const start = seg.text.indexOf("const");
    expect(
      segmentRangesToColumns(seg, [{ start, end: start + 5, id: SEARCH_ACTIVE_HIGHLIGHT }]),
    ).toEqual([{ colStart: 4, colEnd: 9, id: SEARCH_ACTIVE_HIGHLIGHT }]);
  });

  test("maps CJK wide graphemes accurately in a single pass", () => {
    const [seg] = segmentsOf(parsePage("日本語テスト日本語"));
    if (seg === undefined) throw new Error("missing segment");
    // Each CJK char is 2 display columns: 日本語 (0..6), テスト (6..12), 日本語 (12..18).
    expect(
      segmentRangesToColumns(seg, [
        { start: 0, end: 3, id: SEARCH_ACTIVE_HIGHLIGHT },
        { start: 6, end: 9, id: SEARCH_MATCH_HIGHLIGHT },
      ]),
    ).toEqual([
      { colStart: 0, colEnd: 6, id: SEARCH_ACTIVE_HIGHLIGHT },
      { colStart: 12, colEnd: 18, id: SEARCH_MATCH_HIGHLIGHT },
    ]);
  });
});
