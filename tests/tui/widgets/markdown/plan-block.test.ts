import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import { DENSITIES, type Density } from "../../../../src/core/plan/geometry.ts";
import { planPicture } from "../../../../src/core/plan/picture.ts";
import type { PlanRecord } from "../../../../src/core/plan/record.ts";
import type { TicketRecord } from "../../../../src/core/ticket.ts";
import { geometryOf, planGraphOf, routesOf } from "../../../../src/tui/state/plan-view.ts";
import { layoutPage } from "../../../../src/tui/widgets/markdown/layout.ts";
import { pictureLines } from "../../../../src/tui/widgets/markdown/picture-lines.ts";
import type { PageLayout, ReaderData } from "../../../../src/tui/widgets/markdown/runs.ts";
import { lineText, projectState, stylesOf, texts, ticketRecord } from "./helpers.ts";

const ticket = ticketRecord;

/**
 * Root, then Upper and Lower on it, then Next on Upper: three steps. Spare is in no plan. Then a
 * chain of 14, each waiting for the one before.
 */
const TICKETS: readonly TicketRecord[] = [
  ticket(1, "Root", "complete"),
  ticket(2, "Upper", "started", { dependsOn: [1] }),
  ticket(3, "Lower", "unstarted", { dependsOn: [1] }),
  ticket(4, "Next", "unstarted", { dependsOn: [2] }),
  ticket(5, "Spare", "unstarted"),
  ...Array.from({ length: 14 }, (_, i) =>
    ticket(6 + i, `Link ${i + 1}`, "unstarted", i === 0 ? {} : { dependsOn: [5 + i] }),
  ),
];

function plan(id: number, name: string, tickets: readonly number[]): PlanRecord {
  return {
    id,
    name,
    description: null,
    lanes: "none",
    include: { tickets, milestones: [] },
    exclude: { tickets: [], milestones: [] },
    tickets: tickets.length,
    complete: 0,
    etag: "AAAAAA",
  };
}

const LAUNCH = plan(1, "Launch", [1, 2, 3, 4]);
const CHAIN = plan(
  3,
  "Chain",
  Array.from({ length: 14 }, (_, i) => 6 + i),
);
// Its one ticket is excluded, so it holds none.
const EMPTY: PlanRecord = { ...plan(2, "Empty", [5]), exclude: { tickets: [5], milestones: [] } };

function dataFor(opened: string[] = [], plans = [LAUNCH, EMPTY, CHAIN]): Partial<ReaderData> {
  const project = projectState({ tickets: TICKETS, plans });
  return {
    project,
    openPlan: (name) => {
      opened.push(name);
    },
  };
}

function laid(source: string, width: number, data: Partial<ReaderData> = dataFor()): PageLayout {
  const lines = source.split("\n");
  return layoutPage(parsePage(source), {
    width,
    icons: ICONS.unicode,
    data,
    sourceLine: (line) => lines[line] ?? "",
  });
}

/** The plan's picture at a density, as the block draws it under the plan's name. */
function pictureAt(density: Density, width: number) {
  const graph = planGraphOf(TICKETS, LAUNCH);
  const geometry = geometryOf(graph, density);
  return {
    geometry,
    lines: pictureLines(
      planPicture({
        graph,
        geometry,
        routes: routesOf(geometry, graph),
        trace: null,
        selected: null,
        icons: ICONS.unicode,
        width,
        height: geometry.height,
      }),
    ),
  };
}

const widthAt = (density: Density) => geometryOf(planGraphOf(TICKETS, LAUNCH), density).width;

describe("the plan block", () => {
  test("draws the plan's name with an expand icon, then its picture at the reader's width, untraced", () => {
    const width = widthAt("normal") + 6;
    const layout = laid("::plan name=launch", width);
    const { lines } = pictureAt("normal", width);
    expect(layout.lines).toEqual([
      {
        runs: [
          { text: "Launch", style: { fg: "accent", bold: true } },
          { text: ` ${ICONS.unicode.expand}`, style: { fg: "accent" } },
        ],
      },
      ...lines,
    ]);
    for (const title of ["Root", "Upper", "Lower", "Next"]) {
      expect(texts(layout).filter((line) => line.includes(`▌ ${title}`))).toHaveLength(1);
    }
    // No card is selected and nothing is traced: every card is drawn in its category's colour.
    expect(stylesOf(layout, "Root")).toEqual(["text on planCardComplete bold"]);
    expect(stylesOf(layout, "Upper")).toEqual(["text on planCardStarted bold"]);
  });

  test("takes the densest density whose width fits, however tall the plan is", () => {
    for (const density of DENSITIES) {
      const width = widthAt(density);
      expect(laid("::plan name=Launch", width).lines.slice(1)).toEqual(
        pictureAt(density, width).lines,
      );
    }
    expect(widthAt("compact")).toBeLessThan(widthAt("normal"));
    const between = widthAt("normal") - 1;
    expect(laid("::plan name=Launch", between).lines.slice(1)).toEqual(
      pictureAt("compact", between).lines,
    );
  });

  test("a plan wider than the reader is cut at the right edge with an overflow cue and no cut line", () => {
    const width = widthAt("mini") - 4;
    const layout = laid("::plan name=Launch", width);
    const { lines } = pictureAt("mini", width);
    expect(layout.lines.slice(1)).toEqual(lines);
    for (const line of layout.lines) expect(lineText(line).length).toBeLessThanOrEqual(width);
    expect(texts(layout).join("\n")).not.toContain("cut at right");
    expect(texts(layout).join("\n")).toContain(ICONS.unicode.moreRight);

    const chain = planGraphOf(TICKETS, CHAIN);
    const chainWidth = geometryOf(chain, "mini").width;
    expect(chainWidth).toBeGreaterThan(80);
    const narrowChain = laid("::plan name=Chain", 48);
    expect(texts(narrowChain).join("\n")).not.toContain("cut at right");
    expect(texts(narrowChain).join("\n")).toContain(ICONS.unicode.moreRight);
  });

  test("a narrow reader cuts the name while keeping the expand icon, and still draws the plan", () => {
    const layout = laid("::plan name=Launch", 4);
    expect(texts(layout)[0]).toBe(`L… ${ICONS.unicode.expand}`);
    expect(layout.lines.slice(1)).toEqual(pictureAt("mini", 4).lines);
    expect(layout.stops).toHaveLength(1);
    expect(texts(laid("::plan name=Launch", 2))[0]).toBe("L…");
    const nerd = layoutPage(parsePage("::plan name=Launch"), {
      width: 60,
      icons: ICONS["nerd-font"],
      data: dataFor(),
    });
    expect(texts(nerd)[0]).toBe(`Launch ${ICONS["nerd-font"].expand}`);
  });

  test("is one stop on the name's line, whose enter and click open the plan by its name", () => {
    const opened: string[] = [];
    const layout = laid("Intro\n\n::plan name=LAUNCH", 120, dataFor(opened));
    expect(layout.stops).toEqual([
      expect.objectContaining({
        line: 2,
        height: 1,
        from: 0,
        to: `Launch ${ICONS.unicode.expand}`.length,
      }),
    ]);
    const stop = layout.stops[0];
    stop?.actions.act?.();
    stop?.actions.click?.({ line: 0, column: 2 });
    expect(opened).toEqual(["LAUNCH", "LAUNCH"]);
    // A reader that opens no plan draws it with no expand icon and no stop.
    const { openPlan: _, ...noOpener } = dataFor();
    const plain = laid("::plan name=Launch", 120, noOpener);
    expect(texts(plain)[0]).toBe("Launch");
    expect(plain.stops).toEqual([]);
  });

  test("a plan that holds no tickets says so, and is still a stop", () => {
    const layout = laid("::plan name=Empty", 60);
    expect(texts(layout)).toEqual([`Empty ${ICONS.unicode.expand}`, "The plan holds no tickets"]);
    expect(layout.stops).toHaveLength(1);
  });

  test("a missing name and an unknown plan draw a problem line, with no stop", () => {
    for (const [source, text] of [
      ["::plan Launch", '▲ "plan" needs name=<plan>'],
      ['::plan name="Ghost"', '▲ plan "Ghost" does not exist'],
    ] as const) {
      const layout = laid(source, 60);
      expect(texts(layout)).toEqual([text]);
      expect(stylesOf(layout, text)).toEqual(["warning"]);
      expect(layout.stops).toEqual([]);
    }
  });

  test("an unknown plan's name with a tab draws as one line that fits a narrow reader", () => {
    const layout = laid('::plan name="a\tb"', 12);
    expect(texts(layout)).toEqual(['▲ plan "a b…']);
    for (const run of layout.lines[0]?.runs ?? []) expect(run.text).not.toContain("\t");
    expect(lineText(layout.lines[0] ?? { runs: [] }).length).toBeLessThanOrEqual(12);
  });

  test("with no project it draws its line as written", () => {
    const layout = laid("::plan name=Launch", 60, {});
    expect(texts(layout)).toEqual(["::plan name=Launch"]);
    expect(layout.stops).toEqual([]);
  });

  test("a plan renamed in the state is found by its new name only", () => {
    const renamed = { ...LAUNCH, name: "Ship" };
    expect(texts(laid("::plan name=Launch", 60, dataFor([], [renamed])))).toEqual([
      '▲ plan "Launch" does not exist',
    ]);
    expect(texts(laid("::plan name=ship", 120, dataFor([], [renamed])))[0]).toBe(
      `Ship ${ICONS.unicode.expand}`,
    );
  });
});
