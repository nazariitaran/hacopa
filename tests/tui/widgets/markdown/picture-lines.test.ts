import { describe, expect, test } from "bun:test";
import { CELL_BOLD, type CellPicture, pictureText } from "../../../../src/core/drawing/picture.ts";
import { ICONS } from "../../../../src/core/icons.ts";
import { cellGeometry } from "../../../../src/core/plan/geometry.ts";
import { LANE_KINDS } from "../../../../src/core/plan/lanes.ts";
import { layoutPlan } from "../../../../src/core/plan/layout.ts";
import { planPicture } from "../../../../src/core/plan/picture.ts";
import { routeEdges } from "../../../../src/core/plan/routing.ts";
import type { ColourToken } from "../../../../src/core/themes/tokens.ts";
import { pictureLines } from "../../../../src/tui/widgets/markdown/picture-lines.ts";
import { PLAN_BIG, planTicket } from "../../../fixtures/plans.ts";

function picture(rows: readonly string[], fg: ColourToken[][], bg: ColourToken[][]): CellPicture {
  const width = rows[0]?.length ?? 0;
  return {
    width,
    height: rows.length,
    chars: rows.flatMap((row) => [...row]),
    fg: fg.flat(),
    bg: bg.flat(),
    attributes: new Uint8Array(width * rows.length),
  };
}

describe("a picture as page lines", () => {
  test("a run for each stretch drawn alike, a cell on the background with no bg", () => {
    const shown = picture(
      ["ab cd"],
      [["accent", "accent", "text", "planNeeds", "planNeeds"]],
      [["surface", "surface", "background", "background", "planCardStarted"]],
    );
    const attributes = new Uint8Array([CELL_BOLD, CELL_BOLD, 0, 0, 0]);
    expect(pictureLines({ ...shown, attributes })).toEqual([
      {
        runs: [
          { text: "ab", style: { fg: "accent", bg: "surface", bold: true } },
          { text: " ", style: { fg: "text" } },
          { text: "c", style: { fg: "planNeeds" } },
          { text: "d", style: { fg: "planNeeds", bg: "planCardStarted" } },
        ],
      },
    ]);
  });

  test("a wide grapheme's covered cell adds nothing to its run", () => {
    const shown = picture(["xx"], [["text", "text"]], [["background", "background"]]);
    const lines = pictureLines({ ...shown, chars: ["漢", ""] });
    expect(lines[0]?.runs).toEqual([{ text: "漢", style: { fg: "text" } }]);
  });

  test("a covered cell styled unlike its grapheme makes no run of its own", () => {
    const shown = picture(
      ["xxy"],
      [["accent", "planFaded", "planFaded"]],
      [["surface", "background", "background"]],
    );
    const lines = pictureLines({ ...shown, chars: ["漢", "", "y"] });
    expect(lines[0]?.runs).toEqual([
      { text: "漢", style: { fg: "accent", bg: "surface" } },
      { text: "y", style: { fg: "planFaded" } },
    ]);
  });

  test("the fixture plan gives a line a row, each as wide as the picture and with its text", () => {
    const graph = layoutPlan({ tickets: PLAN_BIG, outside: new Map(), lanes: LANE_KINDS.assignee });
    const geometry = cellGeometry(graph, "compact");
    const painted = planPicture({
      graph,
      geometry,
      routes: routeEdges(graph, geometry),
      trace: null,
      selected: null,
      icons: ICONS.unicode,
      width: 120,
      height: geometry.height,
    });
    const lines = pictureLines(painted);
    expect(lines).toHaveLength(geometry.height);
    const texts = lines.map((line) => line.runs.map((run) => run.text).join(""));
    expect(texts.join("\n")).toBe(pictureText(painted));
    for (const text of texts) expect(Bun.stringWidth(text)).toBe(120);
    for (const line of lines) {
      for (const run of line.runs) expect(run.segment).toBeUndefined();
    }
  });

  test("a title's escape sequence and line break reach no run", () => {
    const graph = layoutPlan({
      tickets: [planTicket(1, { title: "\u001b[31mred\nline" })],
      outside: new Map(),
      lanes: LANE_KINDS.none,
    });
    const geometry = cellGeometry(graph, "compact");
    const painted = planPicture({
      graph,
      geometry,
      routes: routeEdges(graph, geometry),
      trace: null,
      selected: null,
      icons: ICONS.unicode,
      width: geometry.width,
      height: geometry.height,
    });
    const text = pictureLines(painted)
      .flatMap((line) => line.runs)
      .map((run) => run.text)
      .join("");
    expect(text).toContain("red line");
    expect(text).not.toContain("\u001b");
    expect(text).not.toContain("\n");
  });
});
