import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../../src/core/icons.ts";
import { runsWidth, type ViewState } from "../../../../src/tui/widgets/markdown/runs.ts";
import { BLOCK_VIEWS } from "../../../../src/tui/widgets/markdown/views.ts";
import { laidOut, stylesOf, texts } from "./helpers.ts";

/** A view state holding the values given, as a reader's would after the user switched them. */
function stateOf(values: Record<string, unknown>): ViewState {
  return {
    get: <T>(key: string, initial: T): T => (key in values ? (values[key] as T) : initial),
    set(key, value) {
      values[key] = value;
    },
  };
}

const tick = async () => {};

const TABS = [
  "::: tabs",
  "::: tab Summary",
  "The summary, long enough to wrap at forty columns and still more.",
  ":::",
  "::: tab Checklist",
  "- [ ] hidden task",
  ":::",
  "::: tab Third",
  ":::",
  ":::",
].join("\n");

const DETAILS = [
  "::: details Why a rehearsal?",
  "Because the last rollback took four hours.",
  ":::",
  "",
  "::: details Open from the start open=yes",
  "Its body shows, under the title.",
  ":::",
].join("\n");

const CALLOUTS = [
  "::: callout",
  "A note, titled by its tone.",
  ":::",
  "",
  "::: callout tone=tip Try this",
  "Tip body.",
  ":::",
  "",
  "::: callout tone=warning Freeze",
  "Nothing ships on Friday.",
  ":::",
  "",
  "::: callout tone=danger Data loss",
  "The importer drops rows.",
  ":::",
].join("\n");

const COLUMNS = [
  "::: columns",
  "::: column",
  "## Goals",
  "",
  "- One ledger for every market",
  ":::",
  "::: column",
  "## Not in scope",
  "",
  "- The mobile client",
  ":::",
  ":::",
].join("\n");

const BLOCKS = { tabs: TABS, details: DETAILS, callouts: CALLOUTS, columns: COLUMNS };

describe("tabs", () => {
  test("a row of the tabs over the open tab's body; only that body is laid out", () => {
    expect(texts(laidOut(TABS, 80))).toEqual([
      "◆ Summary   Checklist   Third",
      "─".repeat(80),
      "The summary, long enough to wrap at forty columns and still more.",
    ]);
    const second = laidOut(TABS, 80, { state: stateOf({ "0:tab": 1 }) });
    expect(texts(second)).toEqual([
      "  Summary ◆ Checklist   Third",
      "─".repeat(80),
      "□ hidden task",
    ]);
    expect(stylesOf(second, "◆")).toEqual(["accent"]);
    expect(stylesOf(second, "Checklist")).toEqual(["accent bold"]);
    expect(stylesOf(second, "Summary")).toEqual(["mutedText"]);
    expect(stylesOf(second, "─".repeat(80))).toEqual(["border"]);
  });

  test("the row is one stop, wrapped to the width, that switches tabs", () => {
    const values: Record<string, unknown> = {};
    const layout = laidOut(TABS, 20, { state: stateOf(values) });
    expect(texts(layout).slice(0, 3)).toEqual(["◆ Summary", "  Checklist   Third", "─".repeat(20)]);
    const [row, ...others] = layout.stops;
    expect(others).toEqual([]);
    expect(row).toMatchObject({ key: "0:tabs", line: 0, height: 2, from: 0, to: 19 });
    // Past the first tab the row keeps the key and stays where it is.
    expect(row?.actions.previous?.()).not.toBe(false);
    expect(values["0:tab"]).toBeUndefined();
    row?.actions.next?.();
    expect(values["0:tab"]).toBe(1);
    // A click lands on a tab by the line and column in the stop; on the gap, on none.
    row?.actions.click?.({ line: 1, column: 15 });
    expect(values["0:tab"]).toBe(2);
    expect(row?.actions.next?.()).not.toBe(false);
    expect(values["0:tab"]).toBe(2);
    expect(row?.actions.click?.({ line: 1, column: 11 })).toBe(false);
    row?.actions.click?.({ line: 0, column: 3 });
    expect(values["0:tab"]).toBe(0);
  });

  test("a hidden tab's stops are not laid out; the open tab's come after the row", () => {
    const hooks = { task: () => ({ act: () => true }) };
    const first = laidOut(TABS, 80, { markdownStops: hooks });
    expect(first.stops.map((stop) => stop.key)).toEqual(["0:tabs"]);
    const second = laidOut(TABS, 80, { markdownStops: hooks, state: stateOf({ "0:tab": 1 }) });
    expect(second.stops.map((stop) => [stop.key, stop.line])).toEqual([
      ["0:tabs", 0],
      ["0.1.0:0:task", 2],
    ]);
  });

  test("what is not a tab draws below with an inline warning; a tab with no title is named by its place", () => {
    const source = "::: tabs\n::: tab\none\n:::\nloose text\n::: details Inside\n:::\n:::";
    expect(texts(laidOut(source, 40))).toEqual([
      "◆ Tab 1",
      "─".repeat(40),
      "one",
      "",
      '▲ "tabs" holds only "tab", not markdown',
      "loose text",
      "",
      '▲ "tabs" holds only "tab", not "details"',
      "▸ Inside",
    ]);
    expect(texts(laidOut("::: tabs\nonly text\n:::", 40))).toEqual([
      '▲ "tabs" holds only "tab", not markdown',
      "only text",
    ]);
    expect(texts(laidOut("::: tab Alone\nbody\n:::", 40))).toEqual([
      '▲ "tab" stands only in "tabs"',
      "Alone",
      "body",
    ]);
  });
});

describe("expanders", () => {
  test("closed unless open=yes; the title line is a stop that opens and closes it", () => {
    const values: Record<string, unknown> = {};
    const layout = laidOut(DETAILS, 40, { state: stateOf(values) });
    expect(texts(layout)).toEqual([
      "▸ Why a rehearsal?",
      "",
      "▾ Open from the start",
      "  Its body shows, under the title.",
    ]);
    expect([stylesOf(layout, "▸"), stylesOf(layout, "▾")]).toEqual([["accent"], ["accent"]]);
    expect(stylesOf(layout, "Why a rehearsal?")).toEqual(["text bold"]);
    expect(
      layout.stops.map(({ actions, ...stop }) => ({ ...stop, keys: Object.keys(actions).sort() })),
    ).toEqual([
      { key: "0:details", line: 0, height: 1, from: 0, to: 18, keys: ["act", "click", "toggle"] },
      { key: "1:details", line: 2, height: 1, from: 0, to: 21, keys: ["act", "click", "toggle"] },
    ]);
    layout.stops[0]?.actions.act?.();
    layout.stops[1]?.actions.toggle?.();
    expect(values).toEqual({ "0:open": true, "1:open": false });
    expect(texts(laidOut(DETAILS, 40, { state: stateOf(values) }))).toEqual([
      "▾ Why a rehearsal?",
      "  Because the last rollback took four",
      "  hours.",
      "",
      "▸ Open from the start",
    ]);
  });

  test("a closed expander's content has no stops", () => {
    const source = "::: details Outer\n- [ ] inner task\n::: details Inner open=yes\n:::\n:::";
    const hooks = { task: () => ({ act: () => true }) };
    expect(laidOut(source, 40, { markdownStops: hooks }).stops.map((stop) => stop.key)).toEqual([
      "0:details",
    ]);
    const open = laidOut(source, 40, { markdownStops: hooks, state: stateOf({ "0:open": true }) });
    expect(open.stops.map((stop) => [stop.key, stop.line, stop.from])).toEqual([
      ["0:details", 0, 0],
      ["0.0:0:task", 1, 2],
      ["0.1:details", 3, 2],
    ]);
  });
});

describe("callouts", () => {
  test("a bar and an icon in the tone's colour, then the title and the body", () => {
    const layout = laidOut(CALLOUTS, 40);
    expect(texts(layout)).toEqual([
      "┃ ℹ Note",
      "┃ A note, titled by its tone.",
      "",
      "┃ ★ Try this",
      "┃ Tip body.",
      "",
      "┃ ▲ Freeze",
      "┃ Nothing ships on Friday.",
      "",
      "┃ ✖ Data loss",
      "┃ The importer drops rows.",
    ]);
    const bars = layout.lines.flatMap((line) =>
      line.runs.filter((run) => run.text === "┃ ").map((run) => run.style.fg),
    );
    expect([...new Set(bars)]).toEqual(["accent", "success", "warning", "error"]);
    for (const [icon, colour] of [
      ["ℹ", "accent"],
      ["★", "success"],
      ["▲", "warning"],
      ["✖", "error"],
    ]) {
      expect(stylesOf(layout, icon ?? "")).toEqual([colour ?? ""]);
    }
    expect(stylesOf(layout, "Freeze")).toEqual(["text bold"]);
  });

  test("a tone the spec does not allow draws as a note with an inline warning", () => {
    const layout = laidOut("::: callout tone=loud Shout\nbody\n:::", 80);
    expect(texts(layout)).toEqual([
      '▲ tone="loud" is not allowed on "callout": it takes "note", "tip", "warning",',
      '"danger"',
      "┃ ℹ Shout",
      "┃ body",
    ]);
    expect(stylesOf(layout, texts(layout)[0] ?? "")).toEqual(["warning"]);
    expect(stylesOf(layout, "ℹ")).toEqual(["accent"]);
  });

  test("the Nerd Font icons draw in the Nerd Font set", () => {
    const icons = ICONS["nerd-font"];
    const layout = laidOut(CALLOUTS, 40, { icons });
    for (const icon of [icons.note, icons.tip, icons.warning, icons.danger]) {
      expect(texts(layout).some((line) => line.startsWith(`┃ ${icon} `))).toBe(true);
    }
  });
});

describe("columns", () => {
  test("side by side, as wide as each other and a cell apart", () => {
    const layout = laidOut(COLUMNS, 80);
    expect(texts(layout)).toEqual([
      `${"Goals".padEnd(40)}Not in scope`,
      "",
      `${"• One ledger for every market".padEnd(40)}• The mobile client`,
    ]);
    const three = "::: columns\n::: column\na\n:::\n::: column\nb\n:::\n::: column\nc\n:::\n:::";
    expect(texts(laidOut(three, 80))).toEqual([`${"a".padEnd(27)}${"b".padEnd(27)}c`]);
  });

  test("at 40 columns two columns stack: a column would be narrower than 24 cells", () => {
    expect(texts(laidOut(COLUMNS, 40))).toEqual([
      "Goals",
      "",
      "• One ledger for every market",
      "",
      "Not in scope",
      "",
      "• The mobile client",
    ]);
    const two = "::: columns\n::: column\na\n:::\n::: column\nb\n:::\n:::";
    expect(texts(laidOut(two, 49))).toEqual([`${"a".padEnd(25)}b`]);
    expect(texts(laidOut(two, 48))).toEqual(["a", "", "b"]);
  });

  test("each column's stops move right with it", () => {
    const source =
      "::: columns\n::: column\n::: details Left\n:::\n:::\n::: column\n::: details Right\n:::\n:::\n:::";
    const layout = laidOut(source, 80);
    expect(layout.stops.map((stop) => [stop.key, stop.line, stop.from, stop.to])).toEqual([
      ["0.0.0:details", 0, 0, 6],
      ["0.1.0:details", 0, 40, 47],
    ]);
  });
});

describe("task items", () => {
  test("a task is a stop that ticks through the reader's data; a read-only reader gives none", () => {
    const ticked: number[] = [];
    const data = {
      tick: async (line: number) => {
        ticked.push(line);
      },
    };
    const source = "Intro.\n\n> - [ ] quoted task\n\n- plain";
    const layout = laidOut(source, 40, { data });
    expect(
      layout.stops.map(({ actions, ...stop }) => ({ ...stop, keys: Object.keys(actions).sort() })),
    ).toEqual([
      { key: "0:1:task", line: 2, height: 1, from: 2, to: 15, keys: ["act", "click", "toggle"] },
    ]);
    const [stop] = layout.stops;
    stop?.actions.act?.();
    stop?.actions.toggle?.();
    stop?.actions.click?.({ line: 0, column: 0 });
    expect(ticked).toEqual([2, 2, 2]);
    expect(laidOut(source, 40, { data, readOnly: true }).stops).toEqual([]);
    expect(laidOut(source, 40).stops).toEqual([]);
    expect(texts(laidOut(source, 40, { data: { tick }, readOnly: true }))[2]).toBe(
      "│ □ quoted task",
    );
  });
});

describe("nesting", () => {
  test("32 nested blocks draw, and a 33rd shows as text with an inline warning", () => {
    const opens = Array.from({ length: 33 }, (_, n) => `::: callout L${n + 1}`);
    const source = [...opens, "deepest", ...opens.map(() => ":::")].join("\n");
    const lines = texts(laidOut(source, 80));
    expect(lines[31]).toBe(`${"┃ ".repeat(32)}ℹ L32`.trimEnd());
    expect(lines[32]).toContain(`${"┃ ".repeat(32)}▲`);
    expect(lines.some((line) => line === `${"┃ ".repeat(32)}::: callout L33`)).toBe(true);
    expect(lines.some((line) => line === `${"┃ ".repeat(32)}deepest`)).toBe(true);
  });
});

describe("every line fits its width", () => {
  test("every layout block, open and nested, from 1 to 30 columns", () => {
    const nested = `::: callout\n::: details In open=yes\n${COLUMNS}\n${TABS}\n:::\n:::`;
    const sources = [...Object.values(BLOCKS), nested];
    for (const source of sources) {
      for (let width = 1; width <= 30; width++) {
        for (const line of laidOut(source, width).lines) {
          expect({ width, fits: runsWidth(line.runs) <= width }).toEqual({ width, fits: true });
        }
      }
    }
  });
});

test("each layout block has a view", () => {
  for (const name of ["tabs", "tab", "details", "callout", "columns", "column"]) {
    expect({ name, view: BLOCK_VIEWS[name] !== undefined }).toEqual({ name, view: true });
  }
});
