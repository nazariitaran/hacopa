import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import type { PageSummary } from "../../../../src/core/page.ts";
import { DARK } from "../../../../src/core/themes/dark.ts";
import type { TicketRecord } from "../../../../src/core/ticket.ts";
import type { ProjectState } from "../../../../src/tui/state/app-state.ts";
import { ReaderModel } from "../../../../src/tui/widgets/markdown/reader-model.ts";
import {
  type PageLayout,
  type ReaderData,
  type Run,
  type Stop,
  sliceRuns,
} from "../../../../src/tui/widgets/markdown/runs.ts";
import { laidOut, stylesOf, texts } from "./helpers.ts";

function page(id: number, name: string): PageSummary {
  return { id, name, folder: null, created: "", updated: "", etag: "" };
}

function ticket(id: number, title: string, category: TicketRecord["category"]): TicketRecord {
  return {
    id,
    title,
    description: null,
    status: category,
    category,
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "",
    updated: "",
    etag: "",
  };
}

const PROJECT = {
  pages: [page(1, "Setup"), page(2, "Release notes")],
  tickets: [ticket(12, "Fix the login form", "started"), ticket(13, "Ship it", "complete")],
} as unknown as ProjectState;

/** Reader data over the project, which records what the links open. */
function dataOf(opened: string[]): Partial<ReaderData> {
  return {
    project: PROJECT,
    openPage: (name) => opened.push(`page ${name}`),
    openTicket: (id) => opened.push(`ticket ${id}`),
    tick: async () => {},
  };
}

function layout(source: string, width = 60, opened: string[] = []): PageLayout {
  return laidOut(source, width, { data: dataOf(opened) });
}

/** The text a stop covers on each of its lines, its columns counted in display cells. */
function stopText(laid: PageLayout, stop: Stop): string[] {
  return Array.from({ length: stop.height }, (_, n) => {
    const runs = laid.lines[stop.line + n]?.runs ?? [];
    const span = stop.spans?.[n] ?? stop;
    return sliceRuns(runs, span.from, span.to)
      .map((run) => run.text)
      .join("");
  });
}

function runWith(laid: PageLayout, text: string): Run | undefined {
  return laid.lines.flatMap((line) => line.runs).find((run) => run.text === text);
}

describe("wiki links in the reader's layout", () => {
  test("a page link found ignoring case draws in accent, one to no page in error; each is a stop", () => {
    const opened: string[] = [];
    const laid = layout("See [[setup]], [[Gone|the old page]] and [web](https://x.y).", 80, opened);
    expect(texts(laid)).toEqual(["See setup, the old page and web."]);
    expect(stylesOf(laid, "setup")).toEqual(["accent underline"]);
    expect(stylesOf(laid, "the old page")).toEqual(["error underline"]);
    expect(stylesOf(laid, "web")).toEqual(["accent underline"]);
    // The web link is no stop.
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([["setup"], ["the old page"]]);
    for (const stop of laid.stops) stop.actions.act?.();
    expect(opened).toEqual(["page setup", "page Gone"]);
  });

  test("a ticket link shows its title in its status's colour, unless it has text of its own", () => {
    const opened: string[] = [];
    const laid = layout("[[#12]], [[#13|shipped]] and [[#99]].", 80, opened);
    expect(texts(laid)).toEqual(["#12 Fix the login form, shipped and #99 unknown ticket."]);
    const colours = ["#12", "Fix the login form", "shipped", "#99", "unknown ticket"].map((text) =>
      stylesOf(laid, text).join(),
    );
    expect(colours).toEqual([
      "statusStarted underline",
      "statusStarted underline",
      "statusComplete underline",
      "error underline",
      "error underline",
    ]);
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([
      ["#12 Fix the login form"],
      ["shipped"],
      ["#99 unknown ticket"],
    ]);
    // The title is not the page's text: a selection over it maps to no segment.
    expect(runWith(laid, "#12")?.segment).toBe("0:0:0");
    expect(runWith(laid, " Fix the login form")?.segment).toBeUndefined();
    for (const stop of laid.stops) stop.actions.click?.({ line: 0, column: 0 });
    expect(opened).toEqual(["ticket 12", "ticket 13", "ticket 99"]);
  });

  test("a link that wraps is one stop, over its part of each line", () => {
    const laid = layout("Read the [[#12]] first.", 16);
    expect(texts(laid)).toEqual(["Read the #12 Fix", "the login form", "first."]);
    expect(laid.stops).toHaveLength(1);
    const [stop] = laid.stops;
    if (stop === undefined) throw new Error("no stop");
    expect({ line: stop.line, height: stop.height, from: stop.from, to: stop.to }).toEqual({
      line: 0,
      height: 2,
      from: 0,
      to: 16,
    });
    expect(stopText(laid, stop)).toEqual(["#12 Fix", "the login form"]);
    // Behind a callout's bar, each line of it moves right with the bar.
    const barred = layout("::: callout\nRead the [[#12]] first.\n:::", 18);
    expect(barred.stops.map((each) => stopText(barred, each))).toEqual([
      ["#12 Fix", "the login form"],
    ]);
  });

  test("a link in a task item is a stop after the task's, inside it", () => {
    const laid = layout("- [ ] Follow [[Setup]] to the end");
    expect(laid.stops.map((stop) => stop.key)).toEqual(["0:0:task", "0:0:link:1"]);
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([
      ["□ Follow Setup to the end"],
      ["Setup"],
    ]);
  });

  test("links in headings, quotes, lists, table cells and layout blocks are stops; hidden ones are not", () => {
    const source = [
      "# On [[Setup]]",
      "",
      "> quoted [[Setup]]",
      "",
      "- item [[Setup]]",
      "  - nested [[Setup]]",
      "",
      "| Name | Link |",
      "| --- | --- |",
      "| a | [[#13]] |",
      "",
      "::: callout tone=tip",
      "In a callout [[Setup]]",
      ":::",
      "",
      "::: details Closed",
      "Hidden [[Setup]]",
      ":::",
      "",
      "::: columns",
      "::: column",
      "Left [[Setup]]",
      ":::",
      "::: column",
      "Right [[Release notes]]",
      ":::",
      ":::",
    ].join("\n");
    const laid = layout(source, 60);
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([
      ["Setup"],
      ["Setup"],
      ["Setup"],
      ["Setup"],
      ["#13 Ship it"],
      ["Setup"],
      ["▸ Closed"],
      ["Setup"],
      ["Release notes"],
    ]);
    expect(texts(laid).join("\n")).not.toContain("Hidden");
  });

  test("a ticket link's own text, even #12, shows no title; links side by side are a stop each", () => {
    const laid = layout("[[#012]], [[#12|#12]] and [[Setup]][[Setup]]", 80);
    expect(texts(laid)).toEqual(["#012 Fix the login form, #12 and SetupSetup"]);
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([
      ["#012 Fix the login form"],
      ["#12"],
      ["Setup"],
      ["Setup"],
    ]);
  });

  test("a CJK link that wraps is one stop over its cells on each line", () => {
    const laid = layout("見て [[日本語の長いページ名]] です", 10);
    expect(texts(laid)).toEqual(["見て 日本", "語の長いペ", "ージ名 で", "す"]);
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([
      ["日本", "語の長いペ", "ージ名"],
    ]);
    expect(laid.stops[0]?.spans).toEqual([
      { from: 5, to: 9 },
      { from: 0, to: 10 },
      { from: 0, to: 6 },
    ]);
  });

  test("a table cell cut short puts its … in the link only when some of the link shows", () => {
    // The link fits up to the cut: the … that cuts the text after it is no part of it.
    const ends = layout("| [[Setup]] and more |\n| --- |", 6);
    expect(texts(ends)[0]).toBe("Setup…");
    expect(ends.stops.map((stop) => stopText(ends, stop))).toEqual([["Setup"]]);
    expect(stylesOf(ends, "…")).toEqual(["text bold"]);
    // Too wide to show a cell of: no stop, and the … is plain.
    const wide = layout("| x | [[日本語]] |\n| --- | --- |", 6);
    expect(texts(wide)[0]).toBe("x │ …");
    expect(wide.stops).toEqual([]);
    expect(stylesOf(wide, "…")).toEqual(["text bold"]);
  });

  test("a link in the open tab and in an open expander is a stop; one in a tab not shown is not", () => {
    const source = [
      "::: tabs",
      "::: tab One",
      "Shown [[Setup]]",
      ":::",
      "::: tab Two",
      "Hidden [[Release notes]]",
      ":::",
      ":::",
      "",
      "::: details Open open=yes",
      "Inside [[#13]]",
      ":::",
    ].join("\n");
    const laid = layout(source, 40);
    expect(laid.stops.map((stop) => stopText(laid, stop))).toEqual([
      ["◆ One   Two"],
      ["Setup"],
      ["▾ Open"],
      ["#13 Ship it"],
    ]);
  });

  test("a reader given no project draws links in accent, with no stop", () => {
    const laid = laidOut("[[Gone]] and [[#99]]", 40);
    expect(texts(laid)).toEqual(["Gone and #99"]);
    expect(stylesOf(laid, "Gone")).toEqual(["accent underline"]);
    expect(laid.stops).toEqual([]);
  });
});

describe("a wrapped link in the reader", () => {
  const source = "Read the [[#12]] first.";
  const opened: string[] = [];
  const model = new ReaderModel({
    page: parsePage(source),
    source,
    icons: ICONS.unicode,
    colours: DARK.colours,
    data: dataOf(opened),
    focused: true,
  });
  model.setWidth(16);
  model.setHeight(5);

  test("a click on its second line opens it, one beside it on those lines does not", () => {
    expect(model.click(1, 15)).toBe(false);
    expect(model.click(0, 3)).toBe(false);
    expect(opened).toEqual([]);
    expect(model.click(1, 2)).toBe(true);
    expect(opened).toEqual(["ticket 12"]);
  });

  test("its highlight covers its own part of each line", () => {
    expect(model.lineAt(0)?.highlight).toEqual({ from: 9, to: 16 });
    expect(model.lineAt(1)?.highlight).toEqual({ from: 0, to: 14 });
    expect(model.lineAt(2)?.highlight).toBeUndefined();
  });
});
