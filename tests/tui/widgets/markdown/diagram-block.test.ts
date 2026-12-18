import { afterEach, describe, expect, spyOn, test } from "bun:test";
import * as diagrams from "../../../../src/core/diagram/diagram.ts";
import * as pictures from "../../../../src/core/diagram/picture.ts";
import { DIAGRAM_LIMITS } from "../../../../src/core/diagram/source.ts";
import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import type { ColourToken } from "../../../../src/core/themes/tokens.ts";
import { revealAncestors } from "../../../../src/tui/widgets/markdown/highlights.ts";
import { layoutPage } from "../../../../src/tui/widgets/markdown/layout.ts";
import {
  graphemesOf,
  type PageLayout,
  type ReaderData,
  type ViewState,
} from "../../../../src/tui/widgets/markdown/runs.ts";
import { SAMPLE_NAMES, SAMPLES } from "../../../fixtures/diagrams/samples.ts";
import { laidOut, lineText, stylesOf, texts } from "./helpers.ts";

const fence = (source: string, lang = "mermaid") => `\`\`\`${lang}\n${source}\n\`\`\``;

const FG_LETTERS: { readonly [K in ColourToken]?: string } = {
  text: "t",
  mutedText: "m",
  accent: "a",
  success: "g",
  warning: "y",
};

/**
 * The layout's tokens as two grids of letters: the colour of each cell that draws something, upper
 * case when bold, and each cell's background where it has one.
 */
function tokens(layout: PageLayout): string {
  const fg: string[] = [];
  const bg: string[] = [];
  for (const line of layout.lines) {
    let front = "";
    let back = "";
    for (const run of line.runs) {
      for (const grapheme of graphemesOf(run.text)) {
        const letter = FG_LETTERS[run.style.fg] ?? "?";
        const shown = grapheme.text.trim() === "" ? " " : letter;
        const cell = run.style.bold === true ? shown.toUpperCase() : shown;
        front += cell.repeat(Math.max(1, grapheme.cells));
        back += (run.style.bg?.[0] ?? " ").repeat(Math.max(1, grapheme.cells));
      }
    }
    fg.push(front.trimEnd());
    bg.push(back.trimEnd());
  }
  return `${fg.join("\n")}\n\n${bg.join("\n")}`;
}

const widest = (layout: PageLayout) =>
  Math.max(...layout.lines.map((line) => Bun.stringWidth(lineText(line))));

describe("a mermaid fence of a kind drawn", () => {
  for (const name of SAMPLE_NAMES) {
    for (const width of [80, 120]) {
      test(`the ${name} sample at ${width} columns, as text and as tokens`, () => {
        const layout = laidOut(`Before.\n\n${fence(SAMPLES[name])}\n\nAfter.`, width);
        expect(widest(layout)).toBeLessThanOrEqual(width);
        expect(texts(layout).join("\n")).toMatchSnapshot();
        expect(tokens(layout)).toMatchSnapshot();
      });
    }
  }

  test("is captioned with its title, else with its kind, in the plan name's style", () => {
    expect(texts(laidOut(fence(SAMPLES.flowchart), 120))[0]).toBe("Checkout");
    expect(stylesOf(laidOut(fence(SAMPLES.flowchart), 120), "Checkout")).toEqual(["accent bold"]);
    const untitled = {
      flowchart: "flowchart TD\n  a --> b",
      state: "stateDiagram-v2\n  [*] --> A",
      c4: 'C4Context\n  Person(p, "P")',
      sequence: "sequenceDiagram\n  A->>B: hi",
      er: "erDiagram\n  A ||--o{ B : has",
      mindmap: "mindmap\n  Root",
    };
    expect(SAMPLE_NAMES.map((name) => texts(laidOut(fence(untitled[name]), 80))[0])).toEqual([
      "Flowchart",
      "State diagram",
      "C4 diagram",
      "Sequence diagram",
      "ER diagram",
      "Mind map",
    ]);
  });

  test("its caption is cut with … to the width, and the picture to the width too", () => {
    const layout = laidOut(fence(SAMPLES.state), 10);
    expect(texts(layout)[0]).toBe("Order lif…");
    expect(widest(layout)).toBeLessThanOrEqual(10);
  });

  test("a C4 diagram too wide at full detail falls back to compact when that fits", () => {
    const full = diagrams.diagramOf(SAMPLES.c4, "full");
    const compact = diagrams.diagramOf(SAMPLES.c4, "compact");
    const layout = laidOut(fence(SAMPLES.c4), 145);
    const shown = texts(layout).join("\n");
    expect(shown).not.toContain(ICONS.unicode.moreRight);
    // The relationships' technologies are compact's to leave out.
    expect(shown).toContain("Shops");
    expect(shown).not.toContain("[HTTPS]");
    expect(compact.scene?.width).toBeLessThan(full.scene?.width ?? 0);
    expect(texts(laidOut(fence(SAMPLES.c4), 160)).join("\n")).toContain("[HTTPS]");
  });

  test("an ER diagram is drawn at full detail when it fits, compact when only that fits, else full and cut", () => {
    const fullShown = texts(laidOut(fence(SAMPLES.er), 190)).join("\n");
    expect(fullShown).toContain("uuid       customer_id  FK");
    expect(fullShown).toContain("shipping address");
    expect(fullShown).not.toContain(ICONS.unicode.moreRight);

    const compactShown = texts(laidOut(fence(SAMPLES.er), 150)).join("\n");
    expect(compactShown).toContain("customer_id  FK");
    expect(compactShown).not.toContain("uuid");
    expect(compactShown).not.toContain("shipping address");
    expect(compactShown).not.toContain(ICONS.unicode.moreRight);

    const cut = laidOut(fence(SAMPLES.er), 100);
    const cutShown = texts(cut).join("\n");
    expect(cutShown).toContain("uuid");
    expect(cutShown).toContain(ICONS.unicode.moreRight);
    expect(widest(cut)).toBe(100);
  });

  test("one too wide at both details is drawn at full detail with a right overflow cue and no cut line", () => {
    const layout = laidOut(fence(SAMPLES.c4), 120);
    const shown = texts(layout).join("\n");
    expect(shown).not.toContain("cut at right");
    expect(shown).toContain(ICONS.unicode.moreRight);
    expect(stylesOf(layout, ICONS.unicode.moreRight)).toEqual(["accent bold"]);
    expect(shown).toContain("Shops [HTTPS]");
    expect(widest(layout)).toBe(120);
    // Switching icon sets redraws the overflow cue with the new set.
    const nerd = layoutPage(parsePage(fence(SAMPLES.c4)), {
      width: 120,
      icons: ICONS["nerd-font"],
    });
    expect(texts(nerd).join("\n")).toContain(ICONS["nerd-font"].moreRight);
  });

  test("a flowchart LR is drawn top to bottom, with its note muted under it", () => {
    const layout = laidOut(fence("flowchart LR\n  a[Start] --> b[End]"), 80);
    const shown = texts(layout);
    expect(shown.findIndex((line) => line.includes("Start"))).toBeLessThan(
      shown.findIndex((line) => line.includes("End")),
    );
    expect(shown.at(-1)).toBe("drawn top to bottom");
    expect(stylesOf(layout, "drawn top to bottom")).toEqual(["mutedText"]);
  });

  test("lines of its source it does not read are muted under it, at their page lines, before its notes", () => {
    const source = "flowchart LR\n  a[Start] --> b[End]\n  this is not flowchart\n  b --> c[Done]";
    const layout = laidOut(`Before.\n\n${fence(source)}`, 80);
    const message = "this line is not flowchart syntax hacopa reads";
    expect(texts(layout).slice(-2)).toEqual([`line 6: ${message}`, "drawn top to bottom"]);
    expect(stylesOf(layout, "line 6")).toEqual(["mutedText"]);
    expect(texts(layout).join("\n")).toContain("Done");
  });

  test("more than three such lines are one line", () => {
    const junk = Array.from({ length: 4 }, (_, i) => `  not flowchart ${i}`).join("\n");
    const layout = laidOut(fence(`flowchart TD\n  a --> b\n${junk}`), 80);
    expect(texts(layout).at(-1)).toBe(
      "4 problems, first at line 4: this line is not flowchart syntax hacopa reads",
    );
  });

  test("a note longer than the width wraps", () => {
    const layout = laidOut(fence("flowchart LR\n  a --> b"), 12);
    expect(texts(layout).slice(-2)).toEqual(["drawn top to", "bottom"]);
  });

  test("labels and titles reach the page without escape sequences", () => {
    const source =
      "---\ntitle: Evil \x1b]52;c;aGk=\x07title\n---\nflowchart TD\n  a[\x1b[31mred] --> b";
    const shown = texts(laidOut(fence(source), 80)).join("\n");
    expect(shown).not.toContain("\x1b");
    expect(shown).not.toContain("\x07");
    expect(shown).toContain("red");
  });
});

describe("a mermaid fence drawn as code", () => {
  test("a kind not drawn, a class diagram, draws as an ordinary code block with its segments", () => {
    const source = "classDiagram\n  Animal <|-- Duck";
    const page = `Intro.\n\n${fence(source)}`;
    expect(laidOut(page, 80)).toEqual(laidOut(page, 80, { fenceViews: {} }));
    expect(texts(laidOut(page, 80)).slice(2)).toEqual([
      "mermaid".padStart(79),
      " classDiagram",
      "   Animal <|-- Duck",
    ]);
    expect(laidOut(page, 80).stops).toEqual([]);
  });

  test("a fence of a kind drawn with nothing to draw draws as code, with no stop", () => {
    for (const source of [
      "flowchart TD\n  this is not mermaid at all\n  nor is this",
      "sequenceDiagram\n  this is not mermaid at all",
    ]) {
      expect(laidOut(fence(source), 80)).toEqual(laidOut(fence(source), 80, { fenceViews: {} }));
      expect(laidOut(fence(source), 80).stops).toEqual([]);
    }
  });

  test("a fence over a limit draws as code", () => {
    const over = ["flowchart TD", ...Array.from({ length: 121 }, (_, i) => `  n${i}`)].join("\n");
    expect(diagrams.diagramOf(over).scene).toBeNull();
    expect(laidOut(fence(over), 80)).toEqual(laidOut(fence(over), 80, { fenceViews: {} }));
    const long = `flowchart TD\n${"  a --> b\n".repeat(DIAGRAM_LIMITS.sourceLength / 10)}`;
    expect(laidOut(fence(long), 80).stops).toEqual([]);
  });

  test("a language that names an object's member, constructor or __proto__, draws as code", () => {
    for (const lang of ["constructor", "__proto__", "toString"]) {
      const layout = laidOut(fence("graph TD\n  a --> b", lang), 80);
      expect(texts(layout)).toEqual([lang.padStart(79), " graph TD", "   a --> b"]);
      expect(revealAncestors(parsePage(fence("x", lang)).nodes, "0:0:0")).toEqual([]);
    }
  });

  test("the language matches in any case; another language is not a diagram", () => {
    expect(texts(laidOut(fence(SAMPLES.state, "Mermaid"), 80))[0]).toBe("Order lifecycle");
    expect(texts(laidOut(fence(SAMPLES.state, "text"), 80))[0]).toBe("text".padStart(79));
  });
});

/** A view state that keeps what it is given, as a mounted reader's does. */
function keptState(): ViewState & { values: Map<string, unknown> } {
  const values = new Map<string, unknown>();
  return {
    values,
    get: <T>(key: string, initial: T) => (values.has(key) ? (values.get(key) as T) : initial),
    set: (key, value) => {
      values.set(key, value);
    },
  };
}

describe("the caption's stop", () => {
  const page = `Intro.\n\n${fence(SAMPLES.state)}`;

  test("without openDiagram, the caption has no stop and no toggle action", () => {
    expect(laidOut(page, 80).stops).toEqual([]);
    expect(laidOut(page, 80, { readOnly: true }).stops).toEqual([]);
  });

  test("given openDiagram, the caption shows the expand icon and act and click open by fence index", () => {
    const opened: number[] = [];
    const data: Partial<ReaderData> = { openDiagram: (index) => opened.push(index) };
    const body = [
      fence("classDiagram\n  A <|-- B"),
      fence(SAMPLES.state),
      fence(SAMPLES.flowchart),
    ];
    const layout = laidOut(body.join("\n\n"), 120, { data });
    expect(texts(layout)[4]).toBe(`Order lifecycle ${ICONS.unicode.expand}`);
    expect(stylesOf(layout, ICONS.unicode.expand)).toEqual(["accent", "accent"]);
    const captions = layout.stops.filter((stop) => stop.clickOnly !== true);
    expect(captions.map((stop) => [stop.key, stop.from, stop.to])).toEqual([
      ["0:1:diagram", 0, `Order lifecycle ${ICONS.unicode.expand}`.length],
      ["0:2:diagram", 0, `Checkout ${ICONS.unicode.expand}`.length],
    ]);
    expect(Object.keys(captions[0]?.actions ?? {}).sort()).toEqual(["act", "click"]);
    captions[0]?.actions.act?.();
    captions[1]?.actions.click?.({ line: 0, column: 0 });
    expect(opened).toEqual([1, 2]);
    // Narrow widths cut the title while keeping the expand icon; widths <= 2 drop the icon.
    expect(texts(laidOut(fence(SAMPLES.state), 10, { data }))[0]).toBe(
      `Order l… ${ICONS.unicode.expand}`,
    );
    expect(texts(laidOut(fence(SAMPLES.state), 2, { data }))[0]).toBe("O…");
    // Wide graphemes cut cleanly without exceeding the width.
    const cjk = fence("---\ntitle: 漢字図面\n---\nflowchart TD\n  a --> b");
    expect(texts(laidOut(cjk, 5, { data }))[0]).toBe(`漢… ${ICONS.unicode.expand}`);
    expect(Bun.stringWidth(texts(laidOut(cjk, 5, { data }))[0] ?? "")).toBeLessThanOrEqual(5);
    // Nerd Font icon set draws its expand icon.
    const nerd = layoutPage(parsePage(fence(SAMPLES.state)), {
      width: 80,
      icons: ICONS["nerd-font"],
      data,
    });
    expect(texts(nerd)[0]).toBe(`Order lifecycle ${ICONS["nerd-font"].expand}`);
  });

  test("in a list or a quote, the stop moves with the diagram's lead", () => {
    const data: Partial<ReaderData> = { openDiagram: () => {} };
    const layout = laidOut(`> ${fence(SAMPLES.state).split("\n").join("\n> ")}`, 80, { data });
    expect(texts(layout)[0]).toBe(`│ Order lifecycle ${ICONS.unicode.expand}`);
    const caption = layout.stops[0];
    expect([caption?.line, caption?.from, caption?.to]).toEqual([
      0,
      2,
      2 + `Order lifecycle ${ICONS.unicode.expand}`.length,
    ]);
    const picture = layout.stops[1];
    expect(picture?.clickOnly).toBe(true);
    expect(picture?.from).toBe(2);
    expect(lineText(layout.lines[1] ?? { runs: [] }).slice(0, 2)).toBe("│ ");
  });

  test("a click-only stop covers the drawing, and its click opens the diagram", () => {
    const opened: number[] = [];
    const data: Partial<ReaderData> = { openDiagram: (index) => opened.push(index) };
    const page = `Intro.\n\n${fence(SAMPLES.flowchart)}\n\nAfter.`;
    const layout = laidOut(page, 120, { data });
    const shown = texts(layout);
    const caption = layout.stops.find((stop) => stop.key === "0:1:diagram");
    const picture = layout.stops.find((stop) => stop.key === "0:1:picture");
    expect(caption?.clickOnly).toBeUndefined();
    expect(picture?.clickOnly).toBe(true);
    expect(Object.keys(picture?.actions ?? {})).toEqual(["click"]);
    const first = (caption?.line ?? 0) + 1;
    const last = shown.indexOf("After.") - 2;
    expect([picture?.line, (picture?.line ?? 0) + (picture?.height ?? 0) - 1]).toEqual([
      first,
      last,
    ]);
    const widest = Math.max(
      ...layout.lines.slice(first, last + 1).map((each) => Bun.stringWidth(lineText(each))),
    );
    expect([picture?.from, picture?.to]).toEqual([0, widest]);
    picture?.actions.click?.({ line: 3, column: 4 });
    expect(opened).toEqual([0]);
  });

  test("no click-only stop while the source shows or without openDiagram", () => {
    const page = fence(SAMPLES.flowchart);
    expect(laidOut(page, 120).stops).toEqual([]);
    const data: Partial<ReaderData> = { openDiagram: () => {} };
    const state = keptState();
    state.values.set("0:0:source", true);
    const shown = laidOut(page, 120, { data, state });
    expect(shown.stops.map((stop) => stop.key)).toEqual(["0:0:diagram"]);
  });
});

describe("the diagrams' cache", () => {
  const spies: { mockRestore(): void }[] = [];
  afterEach(() => {
    for (const spy of spies.splice(0)) spy.mockRestore();
  });

  function counted() {
    const parse = spyOn(diagrams, "diagramOf");
    const draw = spyOn(pictures, "diagramPicture");
    spies.push(parse, draw);
    return { parse, draw };
  }

  /** Sources no other test lays out, so nothing is cached for them yet. */
  const fresh = (tag: string) =>
    [SAMPLES.state, SAMPLES.flowchart].map((source) => fence(`${source}\n%% ${tag}`)).join("\n\n");

  const layoutOf = (page: ReturnType<typeof parsePage>, width: number) =>
    layoutPage(page, { width, icons: ICONS.unicode });

  test("laying out the same page again at the same width parses and draws nothing", () => {
    const { parse, draw } = counted();
    const page = parsePage(fresh("again"));
    const first = layoutOf(page, 120);
    expect(parse).toHaveBeenCalledTimes(2);
    expect(draw).toHaveBeenCalledTimes(2);
    expect(texts(layoutOf(page, 120))).toEqual(texts(first));
    expect(parse).toHaveBeenCalledTimes(2);
    expect(draw).toHaveBeenCalledTimes(2);
  });

  test("another width reuses the scenes, and draws again only a picture cut otherwise", () => {
    const { parse, draw } = counted();
    const page = parsePage(fresh("width"));
    layoutOf(page, 120);
    // Both diagrams still fit whole.
    layoutOf(page, 95);
    expect(parse).toHaveBeenCalledTimes(2);
    expect(draw).toHaveBeenCalledTimes(2);
    // Too narrow for the flowchart: its compact scene is laid out, once, and its full one cut.
    layoutOf(page, 85);
    expect(parse).toHaveBeenCalledTimes(3);
    expect(draw).toHaveBeenCalledTimes(3);
    layoutOf(page, 80);
    layoutOf(page, 120);
    expect(parse).toHaveBeenCalledTimes(3);
  });

  test("a diagram showing its source lays out no scene it does not draw", () => {
    const { parse, draw } = counted();
    const state = keptState();
    state.values.set("0:0:source", true);
    const page = parsePage(fence(`${SAMPLES.c4}\n%% source`));
    // Too wide for its full detail, so drawn it would lay out its compact scene too.
    expect(texts(layoutPage(page, { width: 120, icons: ICONS.unicode, state }))[1]).toBe(
      "mermaid".padStart(119),
    );
    expect(parse).toHaveBeenCalledTimes(1);
    expect(parse.mock.calls[0]?.[1]).toBe("full");
    expect(draw).not.toHaveBeenCalled();
  });

  test("a page parsed again with the fences as they were parses nothing", () => {
    const { parse } = counted();
    const body = fresh("reparsed");
    layoutOf(parsePage(body), 120);
    expect(parse).toHaveBeenCalledTimes(2);
    layoutOf(parsePage(`A paragraph written above.\n\n${body}`), 120);
    expect(parse).toHaveBeenCalledTimes(2);
  });
});
