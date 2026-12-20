import { afterEach, describe, expect, test } from "bun:test";
import { rgbToHex } from "@opentui/core";
import type { NewPlan, PlanRecord } from "../../../src/core/entities/plan.ts";
import type { NewTicket } from "../../../src/core/entities/ticket.ts";
import { ICONS } from "../../../src/core/icons.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { shownPlan } from "../../../src/tui/plans/plan-commands.ts";
import { shownCard } from "../../../src/tui/state/plan-view.ts";
import { footerOf } from "../commands/harness.tsx";
import { until } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { cliJson, idArg, mountTickets, runElsewhere, ticketsProject } from "../tickets/helpers.tsx";
import { coloursOf, columnOf, focusConfirm, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/**
 * Root waits for nothing; Upper and Lower wait for Root and stand one above the other in step 2;
 * Next waits for Upper in step 3.
 */
const DIAMOND: readonly NewTicket[] = [
  { title: "Root", status: "Done" },
  { title: "Upper", status: "In progress", dependsOn: [1] },
  { title: "Lower", status: "To do", dependsOn: [1] },
  { title: "Next", status: "To do", dependsOn: [2] },
];

/** A chain of 12 tickets, each waiting for the one before, and 30 that wait for none. */
const WIDE_AND_TALL: readonly NewTicket[] = [
  ...Array.from({ length: 12 }, (_, i) => ({
    title: `Chain ${i + 1}`,
    status: "To do",
    ...(i === 0 ? {} : { dependsOn: [i] }),
  })),
  ...Array.from({ length: 30 }, (_, i) => ({ title: `Loose ${i + 1}`, status: "To do" })),
];

async function planProject(
  tickets: readonly NewTicket[],
  plan: NewPlan = { name: "Launch" },
  milestones: readonly string[] = [],
): Promise<LoadedApp & { ids: number[] }> {
  const loaded = await ticketsProject(tickets, [], milestones);
  await createPlan(loaded.handle, plan);
  await loaded.app.actions.refresh();
  return loaded;
}

/**
 * The app over the Plans page, with its one plan opened by `enter`. The default is one column
 * wider than the view's old 100, to give the plan the width it was sized for.
 */
async function openPlan(loaded: LoadedApp, size = { width: 101, height: 24 }) {
  const mounted = await mountTickets(mount, loaded, size);
  const { setup } = mounted;
  await step(setup, () => loaded.app.actions.showPage("plans"));
  await mounted.enter();
  const screens = () => screenKinds(loaded);
  const wait = (check: () => boolean) => until(setup, check);
  return { ...mounted, frame: await step(setup), screens, wait };
}

function shown(loaded: LoadedApp) {
  const found = shownPlan(loaded.app);
  if (found === undefined) throw new Error("no plan screen is on top");
  return found;
}

function selected(loaded: LoadedApp): number | null {
  const { graph, view } = shown(loaded);
  return shownCard(graph, view);
}

/** The row of the plan's name, which the legend shares. */
function nameRow(frame: string): number {
  const row = rowOf(frame, "● done · ");
  if (row < 0) throw new Error(`no plan name above the canvas:\n${frame}`);
  return row;
}

/** The line of the plan's name and the legend. */
function nameLine(frame: string): string {
  return lines(frame)[nameRow(frame)] ?? "";
}

/** The line under the plan's name: the selected card and what its trace reaches. */
function about(frame: string): string {
  return (lines(frame)[nameRow(frame) + 1] ?? "").trim();
}

/** The canvas: the lines under the one about the selection, the footer left out. */
function canvas(frame: string): string[] {
  return lines(frame).slice(nameRow(frame) + 2, -1);
}

/** Whether a traced edge, drawn heavy, is on the canvas. */
function traced(frame: string): boolean {
  return canvas(frame).join("\n").includes("━");
}

/** How far the canvas moved between two frames: the move of a card's title drawn in both. */
function panOf(before: string, after: string): { right: number; down: number } {
  const ids = (frame: string) => {
    const at = new Map<string, { row: number; column: number }>();
    for (const [row, line] of lines(frame).entries()) {
      for (const match of line.matchAll(/(Chain|Loose) \d+\b/g)) {
        at.set(match[0], { row, column: columnOf(line, match[0]) });
      }
    }
    return at;
  };
  const after_ = ids(after);
  for (const [id, was] of ids(before)) {
    const now = after_.get(id);
    if (now !== undefined) return { right: was.column - now.column, down: was.row - now.row };
  }
  throw new Error("no card is drawn in both frames");
}

function storedPlan(loaded: LoadedApp): PlanRecord | undefined {
  return loaded.app.getState().project?.plans[0];
}

async function cliPlan(loaded: LoadedApp, name: string): Promise<PlanRecord> {
  const listed = (await cliJson(loaded, ["plan", "list"])) as PlanRecord[];
  const plan = listed.find((record) => record.name === name);
  if (plan === undefined) throw new Error(`no plan ${name}`);
  return plan;
}

/** The background of the card whose bar and text start with `text`, as `▌ Root`. */
function cardBackground(setup: Mounted, text: string): string {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  const column = columnOf(lineWith(frame, text), text) + 2;
  let at = 0;
  for (const span of setup.captureSpans().lines[row]?.spans ?? []) {
    if (column < at + span.width) return rgbToHex(span.bg);
    at += span.width;
  }
  return "";
}

describe("the plan view", () => {
  test("enter on the Plans page opens it: the name, the legend, and nothing selected by default", async () => {
    const loaded = await planProject(DIAMOND);
    const { frame, screens, setup, arrow, pressEscape } = await openPlan(loaded);
    expect(screens()).toEqual(["plans", "plan"]);
    expect(nameLine(frame)).toMatch(/^ +Launch +● done · ◐ in progress · ▷ ready · ⊘ blocked$/);
    const legendLine = nameLine(frame);
    const legendSpans = setup.captureSpans().lines[nameRow(frame)]?.spans ?? [];
    const colourAt = (col: number) => {
      let at = 0;
      for (const span of legendSpans) {
        if (col < at + span.width) return rgbToHex(span.fg);
        at += span.width;
      }
      return "";
    };
    const readyColour = colourAt(columnOf(legendLine, "▷"));
    const blockedColour = colourAt(columnOf(legendLine, "⊘"));
    expect(readyColour).toBe(HACOPA.colours.planReady);
    expect(blockedColour).toBe(HACOPA.colours.planBlocked);
    expect(readyColour).not.toBe(blockedColour);
    expect(frame).not.toContain("step 1");
    expect(selected(loaded)).toBeNull();
    expect(about(frame)).toBe("");
    expect(cardBackground(setup, "▌ Root")).not.toBe(HACOPA.colours.planCardSelected);
    expect(traced(frame)).toBe(false);
    expect(footerOf(frame)).toContain("esc Back");
    expect(footerOf(frame)).not.toContain("Open");
    expect(footerOf(frame)).not.toContain("Remove");

    // Pressing an arrow selects and traces the first card in layout order.
    const selectedFrame = await arrow("right");
    expect(selected(loaded)).toBe(1);
    expect(about(selectedFrame)).toBe("#1 Root · depends on 0 · blocks 3");
    expect(cardBackground(setup, "▌ Root")).toBe(HACOPA.colours.planCardSelected);
    // The traced edges are drawn heavy.
    expect(lineWith(selectedFrame, "▌ Root")).toContain("━┳━━━▶▌ Upper");

    // Escape closes immediately when nothing is selected.
    const fresh = await planProject(DIAMOND);
    const reopened = await openPlan(fresh);
    await reopened.pressEscape();
    expect(reopened.screens()).toEqual(["plans"]);
    await pressEscape();
  });

  test("at 80x24: keeps the trace counts with a long title, shows full no assignee, and shows pan cues", async () => {
    const longTitle =
      "A remarkably long ticket title that would otherwise push the trace counts right off the screen";
    const loaded = await planProject(
      [
        { title: longTitle, status: "Done", assignee: "ana" },
        { title: "Unassigned follow-up", status: "To do", dependsOn: [1] },
        { title: "Step three work", status: "To do", dependsOn: [2] },
        { title: "Step four work", status: "To do", dependsOn: [3] },
      ],
      { name: "Launch", lanes: "assignee" },
    );
    const { arrow, press, setup } = await openPlan(loaded, { width: 80, height: 24 });
    const frame = await arrow("right");
    // The title is cut with …, while the trace counts stay visible at 80 columns.
    expect(about(frame)).toMatch(/^#1 A remarkably long.*… · depends on 0 · blocks 3$/);
    // The "no assignee" lane label is not truncated.
    expect(frame).toContain(" no assignee ");
    expect(frame).not.toContain("no assig…");
    // Zoom to normal so the 4-step graph overflows 80 columns horizontally.
    const zoomed = await press("+");
    expect(zoomed).toContain("»");
    expect(zoomed).not.toContain("«");
    // Pan right: now both left and right cues appear.
    const mid = await step(setup, () => setup.mockInput.pressArrow("right", { shift: true }));
    expect(mid).toContain("«");
    expect(mid).toContain("»");
    // Pan all the way right: only the left cue stays.
    let far = mid;
    for (let i = 0; i < 30; i++) {
      far = await step(setup, () => setup.mockInput.pressArrow("right", { shift: true }));
    }
    expect(far).toContain("«");
    expect(far).not.toContain("»");
  });

  test("a click on a pan cue drawn over a card selects nothing; beside the cue it selects the card", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    // Ten rows tall, the canvas's middle row, where the cues sit, is the chain's.
    const { setup } = await openPlan(loaded, { width: 101, height: 10 });
    const chainRow = rowOf(setup.captureCharFrame(), "#1 Chain 1");
    const panned = await step(setup, () => setup.mockMouse.scroll(20, chainRow, "right"));
    const cueLine = lineWith(panned, "«");
    expect(rowOf(panned, "«")).toBe(chainRow);
    expect(cueLine).toMatch(/^ « #1 Chain 1 .*#4 Chain »$/);
    const left = columnOf(cueLine, "«");
    const right = columnOf(cueLine, "»");

    await step(setup, () => setup.mockMouse.click(left, chainRow));
    await step(setup, () => setup.mockMouse.click(right, chainRow));
    expect(selected(loaded)).toBeNull();
    await step(setup, () => setup.mockMouse.click(left + 1, chainRow));
    expect(selected(loaded)).toBe(1);
    await step(setup, () => setup.mockMouse.click(right - 1, chainRow));
    expect(selected(loaded)).toBe(4);
  });

  test("at 80x24: an outside card with a long title keeps outside the plan and trace counts", async () => {
    const longTitle =
      "A remarkably long upstream dependency title that would otherwise cut off the outside label";
    const loaded = await planProject(
      [
        { title: longTitle, status: "Done" },
        { title: "Downstream", status: "To do", dependsOn: [1] },
      ],
      { name: "Launch", filter: "id = 2" },
    );
    const { arrow } = await openPlan(loaded, { width: 80, height: 24 });
    const frame = await arrow("right");
    expect(about(frame)).toMatch(
      /^#1 A remarkably long.*… · outside the plan · depends on 0 · blocks 1$/,
    );
  });

  test("an arrow moves to the nearest card that way and traces it", async () => {
    const loaded = await planProject(DIAMOND);
    const { arrow, setup } = await openPlan(loaded);
    const moves = [
      { key: "right", card: 1, about: "#1 Root · depends on 0 · blocks 3" },
      { key: "right", card: 2, about: "#2 Upper · depends on 1 · blocks 1" },
      { key: "down", card: 3, about: "#3 Lower · depends on 1 · blocks 0" },
      { key: "up", card: 2, about: "#2 Upper · depends on 1 · blocks 1" },
      { key: "right", card: 4, about: "#4 Next · depends on 2 · blocks 0" },
      { key: "left", card: 2, about: "#2 Upper · depends on 1 · blocks 1" },
      { key: "left", card: 1, about: "#1 Root · depends on 0 · blocks 3" },
    ] as const;
    for (const move of moves) {
      const frame = await arrow(move.key);
      expect(selected(loaded)).toBe(move.card);
      expect(about(frame)).toBe(move.about);
    }
    // With no card further left, the selection stays.
    const frame = await arrow("left");
    expect(selected(loaded)).toBe(1);
    expect(about(frame)).toBe("#1 Root · depends on 0 · blocks 3");
    // Down from Root is Lower, below it and a step on.
    const traced = await arrow("down");
    expect(selected(loaded)).toBe(3);
    // Lower's edge from Root is lit; the one to Upper is not.
    expect(lineWith(traced, "▌ Root")).toContain("━┓───▶▌ Upper");
    expect(lineWith(traced, "▌ Lower")).toContain("┗━━━▶▌ Lower");
    expect(cardBackground(setup, "▌ Lower")).toBe(HACOPA.colours.planCardSelected);
  });

  test("a click on a card selects and traces it; a press and a release on two cards do not", async () => {
    const loaded = await planProject(DIAMOND);
    const { setup, frame } = await openPlan(loaded);
    const at = (text: string) => ({
      x: columnOf(lineWith(frame, `▌ ${text}`), `▌ ${text}`) + 3,
      y: rowOf(frame, `▌ ${text}`),
    });
    const lower = at("Lower");
    const next = at("Next");
    await step(setup, () => setup.mockMouse.pressDown(lower.x, lower.y));
    await step(setup, () => setup.mockMouse.release(next.x, next.y));
    expect(selected(loaded)).toBeNull();
    // A click on the gap between cards selects nothing.
    await step(setup, () => setup.mockMouse.click(lower.x, lower.y + 3));
    expect(selected(loaded)).toBeNull();
    const clicked = await step(setup, () => setup.mockMouse.click(next.x, next.y));
    expect(selected(loaded)).toBe(4);
    expect(traced(clicked)).toBe(true);
    expect(about(clicked)).toBe("#4 Next · depends on 2 · blocks 0");
  });

  test("enter opens the card's ticket; escape comes back with the same card selected", async () => {
    const loaded = await planProject(DIAMOND);
    const { arrow, enter, pressEscape, screens } = await openPlan(loaded);
    await arrow("right");
    await arrow("right");
    await arrow("down");
    const detail = await enter();
    expect(screens()).toEqual(["plans", "plan", "ticket"]);
    expect(loaded.app.getState().screens.at(-1)?.ticketId).toBe(3);
    expect(detail).toContain("Lower");
    const back = await pressEscape();
    expect(screens()).toEqual(["plans", "plan"]);
    expect(selected(loaded)).toBe(3);
    expect(about(back)).toBe("#3 Lower · depends on 1 · blocks 0");
  });

  test("escape clears the selection and trace, then closes the view", async () => {
    const loaded = await planProject(DIAMOND);
    const { arrow, pressEscape, screens, setup } = await openPlan(loaded);
    await arrow("right");
    await arrow("right");
    const cleared = await pressEscape();
    expect(screens()).toEqual(["plans", "plan"]);
    expect(selected(loaded)).toBeNull();
    expect(about(cleared)).toBe("");
    expect(traced(cleared)).toBe(false);
    expect(cardBackground(setup, "▌ Upper")).not.toBe(HACOPA.colours.planCardSelected);
    expect(footerOf(cleared)).toContain("esc Back");
    expect(footerOf(cleared)).not.toContain("Open");
    await pressEscape();
    expect(screens()).toEqual(["plans"]);
  });

  test("opens at the densest density that fits, and - + = and 0 change it", async () => {
    const loaded = await planProject(DIAMOND);
    const { press, frame, setup } = await openPlan(loaded);
    const NORMAL = "▌ ● #1 · done";
    const COMPACT = "▌ ● #1 Root";
    expect(frame).toContain(NORMAL);
    expect(await press("-")).toContain(COMPACT);
    const mini = await press("-");
    expect(mini).toContain("▌#1 ");
    expect(canvas(mini).join("\n")).not.toContain("Root");
    // Mini is the smallest.
    expect(canvas(await press("-")).join("\n")).not.toContain("Root");
    expect(await press("+")).toContain(COMPACT);
    expect(await press("=")).toContain(NORMAL);
    await press("-");
    await press("-");
    expect(await press("0")).toContain(NORMAL);
    // After 0 the density fits the view again: one too narrow for normal draws compact.
    await step(setup, () => setup.resize(90, 24));
    expect(await step(setup)).toContain(COMPACT);
  });

  test("a large plan that fits at no density opens at compact, and - zooms to mini", async () => {
    const wide = await planProject(WIDE_AND_TALL);
    const { press, frame } = await openPlan(wide);
    expect(frame).toContain("▌ ▷ #1 Chain 1");
    const mini = await press("-");
    expect(mini).toContain("▌#1 ");
    expect(canvas(mini).join("\n")).not.toContain("Chain 1");

    const diamond = await planProject(DIAMOND);
    const opened = await openPlan(diamond, { width: 90, height: 24 });
    expect(opened.frame).toContain("▌ ● #1 Root");
  });

  test("the wheel pans by whole cells, summing a burst; shift and the arrows pan too", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    const { setup, frame: start } = await openPlan(loaded);
    const y = rowOf(start, "▌ ▷ #15 ");
    const x = 20;
    const scroll = (direction: "up" | "down" | "left" | "right", times = 1, shift = false) =>
      step(setup, async () => {
        for (let i = 0; i < times; i++) {
          await setup.mockMouse.scroll(x, y, direction, { modifiers: { shift } });
        }
      });
    // One event is three quarters of a row: no whole cell yet.
    expect(panOf(start, await scroll("down"))).toEqual({ right: 0, down: 0 });
    // The burst's four events together make three rows.
    expect(panOf(start, await scroll("down", 3))).toEqual({ right: 0, down: 3 });
    // Sideways, an event is two columns; shift turns the wheel sideways.
    expect(panOf(start, await scroll("right"))).toEqual({ right: 2, down: 3 });
    expect(panOf(start, await scroll("down", 1, true))).toEqual({ right: 4, down: 3 });
    // The pan stops at the plan's edge.
    await scroll("up", 20);
    expect(panOf(start, await scroll("left", 10))).toEqual({ right: 0, down: 0 });

    // A shift+arrow pans a fifth of the view (20 columns wide, 4 rows tall at 101x24).
    const shift = (direction: "up" | "down" | "left" | "right") =>
      step(setup, () => setup.mockInput.pressArrow(direction, { shift: true }));
    expect(panOf(start, await shift("right"))).toEqual({ right: 20, down: 0 });
    expect(panOf(start, await shift("left"))).toEqual({ right: 0, down: 0 });
    expect(panOf(start, await shift("down"))).toEqual({ right: 0, down: 4 });
    expect(panOf(start, await shift("up"))).toEqual({ right: 0, down: 0 });
    // Panning moves no selection.
    expect(selected(loaded)).toBeNull();
  });

  test("a move to a card out of sight pans to it", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    const { arrow } = await openPlan(loaded);
    const expectDrawn = (frame: string, id: number, title: string) => {
      expect(canvas(frame).some((line) => line.includes(`#${id} ${title}`))).toBe(true);
    };
    let frame = "";
    for (let i = 1; i <= 12; i++) {
      frame = await arrow("right");
      expect(selected(loaded)).toBe(i);
      expectDrawn(frame, i, `Chain ${i}`);
    }
    for (let i = 11; i >= 1; i--) {
      frame = await arrow("left");
      expect(selected(loaded)).toBe(i);
      expectDrawn(frame, i, `Chain ${i}`);
    }
    // Down from Chain 1 walks the loose cards, #13 up, in the first column.
    for (let i = 1; i <= 30; i++) {
      frame = await arrow("down");
      expect(selected(loaded)).toBe(12 + i);
      expectDrawn(frame, 12 + i, `Loose ${i}`);
    }
  });

  test("e opens the plan form on the plan", async () => {
    const loaded = await planProject(DIAMOND);
    const { press, screens } = await openPlan(loaded);
    await press("e");
    expect(screens()).toEqual(["plans", "plan", "plan-form"]);
    expect(loaded.app.getState().screens.at(-1)?.planId).toBe(storedPlan(loaded)?.id ?? -1);
  });
});

/** DIAMOND, every ticket in Alpha, with a plan Launch of `filter`. */
async function alphaProject(filter: string, milestones = ["Alpha"]) {
  const loaded = await ticketsProject(
    DIAMOND.map((ticket) => ({ ...ticket, milestone: "Alpha" })),
    [],
    milestones,
  );
  await createPlan(loaded.handle, { name: "Launch", filter });
  await loaded.app.actions.refresh();
  return loaded;
}

describe("removing a ticket", () => {
  test("of one named by id writes a filter that excludes it, after asking", async () => {
    const loaded = await planProject(DIAMOND, { name: "Launch", filter: "id in (1, 2, 3)" });
    const before = storedPlan(loaded);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("down");
    const asked = await page.press("x");
    expect(page.screens()).toEqual(["plans", "plan", "dialog"]);
    expect(asked).toContain("Remove from plan");
    expect(asked).toContain("Remove #3 Lower?");
    expect(await focusConfirm(page.setup)).toBe("[ Remove ]");
    await page.enter();
    const frame = await page.wait(() => storedPlan(loaded)?.etag !== before?.etag);
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(storedPlan(loaded)).toMatchObject({ filter: "id in (1, 2, 3) and id != 3", tickets: 2 });
    expect(loaded.app.getState().notice).toBe('#3 removed from plan "Launch"');
    expect(frame).not.toContain("Lower");
    // The next card in layout order takes the selection.
    expect(selected(loaded)).toBe(2);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({
      filter: "id in (1, 2, 3) and id != 3",
    });
  });

  test("of one in by its milestone adds its exclusion to the filter", async () => {
    const loaded = await alphaProject('milestone = "Alpha"');
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await page.press("x");
    await focusConfirm(page.setup);
    await page.enter();
    const filter = 'milestone = "Alpha" and id != 4';
    const frame = await page.wait(() => storedPlan(loaded)?.filter === filter);
    expect(frame).not.toContain("Next");
    // Next was the last card: the one before it takes the selection.
    expect(selected(loaded)).toBe(3);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ filter });
  });

  test("of one in a plan with no filter writes one that excludes it", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await page.press("x");
    await focusConfirm(page.setup);
    await page.enter();
    const frame = await page.wait(() => storedPlan(loaded)?.filter === "id != 4");
    expect(frame).not.toContain("Next");
    expect(storedPlan(loaded)?.tickets).toBe(3);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ filter: "id != 4" });
  });

  test("of one in a plan whose filter names a deleted milestone removes it, the milestone still named", async () => {
    const loaded = await alphaProject('milestone = "Alpha" or milestone = "Beta"', [
      "Alpha",
      "Beta",
    ]);
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Beta")]);
    await loaded.app.actions.refresh();
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await page.press("x");
    await focusConfirm(page.setup);
    await page.enter();
    const filter = '(milestone = "Alpha" or milestone = "Beta") and id != 4';
    const frame = await page.wait(() => storedPlan(loaded)?.filter === filter);
    expect(loaded.app.getState().notice).toBe('#4 removed from plan "Launch"');
    expect(frame).not.toContain("Next");
    expect(storedPlan(loaded)).toMatchObject({
      missing: [{ field: "milestone", value: "Beta" }],
      tickets: 3,
    });
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ filter });
  });

  test("escape in the question removes nothing", async () => {
    const loaded = await planProject(DIAMOND);
    const before = storedPlan(loaded);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.press("x");
    await page.pressEscape();
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(storedPlan(loaded)).toEqual(before);
  });

  test("a plan changed elsewhere is read again, and nothing is removed", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.press("x");
    await runElsewhere(loaded, [
      "plan",
      "rename",
      await idArg(loaded, "plan", "Launch"),
      "Renamed",
    ]);
    await focusConfirm(page.setup);
    await page.enter();
    const frame = await page.wait(() => storedPlan(loaded)?.name === "Renamed");
    expect(loaded.app.getState().notice).toBe(
      'plan "Launch" changed elsewhere and was read again; nothing was removed',
    );
    expect(storedPlan(loaded)).toMatchObject({ filter: null });
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(nameLine(frame)).toContain(" Renamed ");
    expect(selected(loaded)).toBe(2);
    expect(await cliPlan(loaded, "Renamed")).toMatchObject({ filter: null });
  });

  test("a ticket deleted elsewhere is read away, and the notice says so", async () => {
    const loaded = await alphaProject('milestone = "Alpha"');
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await page.press("x");
    // A ticket's delete leaves the plan's etag as the view drew it.
    await runElsewhere(loaded, ["ticket", "delete", "4"]);
    await focusConfirm(page.setup);
    await page.enter();
    const frame = await page.wait(
      () => !loaded.app.getState().project?.tickets.some((ticket) => ticket.id === 4),
    );
    expect(loaded.app.getState().notice).toBe("#4 was deleted elsewhere; the plan was read again");
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(frame).not.toContain("Next");
    expect(selected(loaded)).toBe(1);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ filter: 'milestone = "Alpha"' });
  });

  test("the last ticket a plan names by id is removed, and the plan then holds none", async () => {
    const loaded = await planProject(DIAMOND, { name: "Launch", filter: "id = 2" });
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(2);
    await page.press("x");
    await focusConfirm(page.setup);
    await page.enter();
    const frame = await page.wait(() => storedPlan(loaded)?.tickets === 0);
    expect(storedPlan(loaded)?.filter).toBe("id = 2 and id != 2");
    expect(loaded.app.getState().notice).toBe('#2 removed from plan "Launch"');
    expect(frame).not.toContain("Upper");
    expect(selected(loaded)).toBeNull();
  });

  test("an outside card can be selected and traced, and x on it does nothing", async () => {
    // Upper and Next are the plan; Root, which Upper waits for, is drawn outside it.
    const loaded = await planProject(DIAMOND, { name: "Launch", filter: "id in (2, 4)" });
    const page = await openPlan(loaded);
    const frame = await page.arrow("right");
    expect(selected(loaded)).toBe(1);
    expect(about(frame)).toBe("#1 Root · outside the plan · depends on 0 · blocks 2");
    expect(frame).toContain("╎ ● #1 · outside");
    expect(footerOf(frame)).not.toContain("Remove");
    const before = storedPlan(loaded);
    await page.press("x");
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(storedPlan(loaded)).toEqual(before);
    await page.arrow("right");
    expect(selected(loaded)).toBe(2);
    expect(footerOf(await step(page.setup))).toContain("x Remove");
  });
});

describe("refresh", () => {
  test("after an outside CLI write, the plan is drawn as it is now", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await runElsewhere(loaded, [
      "plan",
      "update",
      await idArg(loaded, "plan", "Launch"),
      "--filter",
      "id != 3",
    ]);
    await runElsewhere(loaded, ["ticket", "update", "2", "--status", "Done"]);
    const frame = await page.refresh();
    expect(frame).not.toContain("Lower");
    expect(frame).toContain("▌ ● #2 · done");
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(selected(loaded)).toBe(2);
  });

  test("closes the view of a plan deleted elsewhere, saying so", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Launch")]);
    const frame = await page.refresh();
    expect(page.screens()).toEqual(["plans"]);
    expect(loaded.app.getState().notice).toBe('plan "Launch" was deleted');
    expect(frame).toContain("No plans");
  });

  test("a plan that shrinks keeps its pan inside it: a click and a pan act on what is drawn", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    const page = await openPlan(loaded);
    const { setup } = page;
    const bottom = await step(setup, async () => {
      for (let i = 0; i < 250; i++) await setup.mockMouse.scroll(20, 10, "down");
    });
    expect(bottom).toContain("#42 ");
    expect(bottom).not.toContain("#13 ");
    // 12 loose tickets stay: 13 rows of cards, more than the view shows.
    const loose = Array.from({ length: 18 }, (_, i) => i + 13).join(", ");
    await runElsewhere(loaded, [
      "plan",
      "update",
      await idArg(loaded, "plan", "Launch"),
      "--filter",
      `id not in (${loose})`,
    ]);
    const frame = await page.refresh();
    expect(frame).toContain("#42 ");
    const at = rowOf(frame, "▌ ▷ #40 ");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "▌ ▷ #40 "), "▌ ▷ #40 ") + 2, at),
    );
    expect(selected(loaded)).toBe(40);
    const panned = await step(setup, () => setup.mockInput.pressArrow("up", { shift: true }));
    expect(panOf(frame, panned)).toEqual({ right: 0, down: -4 });
  });

  test("a selected card that leaves the plan hands the selection to the first card", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await runElsewhere(loaded, [
      "plan",
      "update",
      await idArg(loaded, "plan", "Launch"),
      "--filter",
      "id != 4",
    ]);
    const frame = await page.refresh();
    expect(selected(loaded)).toBe(1);
    expect(about(frame)).toBe("#1 Root · depends on 0 · blocks 2");
  });
});

describe("a filter that names what the project lacks", () => {
  const notice = 'the filter names what does not exist: milestone "Beta", ticket 4';

  test("puts a warning between the plan's name and the legend, naming each missing reference", async () => {
    const loaded = await alphaProject('milestone in ("Alpha", "Beta") or id = 4', [
      "Alpha",
      "Beta",
    ]);
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Beta")]);
    await runElsewhere(loaded, ["ticket", "delete", "4"]);
    await loaded.app.actions.refresh();
    const { frame, setup } = await openPlan(loaded, { width: 140, height: 24 });
    const line = nameLine(frame);
    const warning = `${ICONS.unicode.warning} ${notice}`;
    expect(line).toContain(warning);
    expect(columnOf(line, "Launch")).toBeLessThan(columnOf(line, warning));
    expect(columnOf(line, warning)).toBeLessThan(columnOf(line, "● done"));
    for (const cell of coloursOf(setup, warning, "● done · ")) {
      if (cell.char !== " ") expect(cell.fg).toBe(HACOPA.colours.warning);
    }
  });

  test("shows the warning once a milestone it names is deleted in the app", async () => {
    const loaded = await alphaProject('milestone = "Beta" or id = 1', ["Alpha", "Beta"]);
    const page = await openPlan(loaded, { width: 140, height: 24 });
    expect(nameLine(page.frame)).not.toContain("does not exist");
    const beta = loaded.app.getState().project?.milestones.find((each) => each.name === "Beta");
    const frame = await step(page.setup, () => loaded.app.actions.deleteMilestone(beta?.id ?? -1));
    expect(nameLine(frame)).toContain('the filter names what does not exist: milestone "Beta"');
  });

  test("a warning too long for the line is cut, the name and the legend kept whole", async () => {
    const loaded = await alphaProject('milestone in ("Alpha", "Beta") or id = 4', [
      "Alpha",
      "Beta",
    ]);
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Beta")]);
    await loaded.app.actions.refresh();
    const { frame } = await openPlan(loaded, { width: 80, height: 24 });
    const line = nameLine(frame);
    expect(line).toContain(" Launch ");
    expect(line).toContain(`${ICONS.unicode.warning} the filter`);
    expect(line).toContain("…");
    expect(line).toContain("● done · ◐ in progress · ▷ ready · ⊘ blocked");
  });

  test("shows no warning when the project has all it names", async () => {
    const loaded = await alphaProject('milestone = "Alpha" or id = 4');
    const { frame } = await openPlan(loaded);
    expect(nameLine(frame)).not.toContain("does not exist");
    expect(nameLine(frame)).not.toContain(ICONS.unicode.warning);
  });
});
