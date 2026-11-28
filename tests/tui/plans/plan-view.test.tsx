import { afterEach, describe, expect, spyOn, test } from "bun:test";
import { rgbToHex } from "@opentui/core";
import { fitDensity } from "../../../src/core/plan/geometry.ts";
import type { NewPlan, PlanRecord } from "../../../src/core/plan/record.ts";
import * as routing from "../../../src/core/plan/routing.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import type { NewTicket } from "../../../src/core/ticket.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { shownPlan } from "../../../src/tui/plans/plan-commands.ts";
import {
  densityOf,
  LAST_INCLUDE_NOTICE,
  type PlanViewState,
  shownCard,
} from "../../../src/tui/state/plan-view.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { cliJson, mountTickets, runElsewhere, ticketsProject, until } from "../tickets/helpers.tsx";
import { columnOf, focusConfirm, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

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
  const screens = () => loaded.app.getState().screens.map((screen) => screen.kind);
  const wait = (check: () => boolean) => until(setup, check);
  return { ...mounted, frame: await step(setup), screens, wait };
}

function shown(loaded: LoadedApp) {
  const found = shownPlan(loaded.app);
  if (found === undefined) throw new Error("no plan screen is on top");
  return found;
}

function view(loaded: LoadedApp): PlanViewState {
  return shown(loaded).view;
}

function selected(loaded: LoadedApp): number | null {
  const { graph, view } = shown(loaded);
  return shownCard(graph, view);
}

/** The line under the plan's name: the selected card and what its trace reaches. */
function about(frame: string): string {
  return (lines(frame)[3] ?? "").trim();
}

function footer(frame: string): string {
  return lineWith(frame, "? Help");
}

function storedPlan(loaded: LoadedApp): PlanRecord | undefined {
  return loaded.app.getState().project?.plans[0];
}

async function cliPlan(loaded: LoadedApp, name: string): Promise<PlanRecord> {
  return (await cliJson(loaded, ["plan", "show", name])) as PlanRecord;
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
    expect(lines(frame)[2]).toMatch(/^ {2}Launch +● done · ◐ in progress · ▷ ready · ⊘ blocked$/);
    const legendLine = lines(frame)[2] ?? "";
    const legendSpans = setup.captureSpans().lines[2]?.spans ?? [];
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
    expect(readyColour).toBe(DARK.colours.planReady);
    expect(blockedColour).toBe(DARK.colours.planBlocked);
    expect(readyColour).not.toBe(blockedColour);
    expect(frame).not.toContain("step 1");
    expect(selected(loaded)).toBeNull();
    expect(view(loaded).traced).toBe(false);
    expect(about(frame)).toBe("");
    expect(cardBackground(setup, "▌ Root")).not.toBe(DARK.colours.planCardSelected);
    expect(lines(frame).slice(2).join("\n")).not.toContain("━");
    expect(footer(frame)).toContain("esc Back");
    expect(footer(frame)).not.toContain("Open");
    expect(footer(frame)).not.toContain("Remove");

    // Pressing an arrow selects and traces the first card in layout order.
    const selectedFrame = await arrow("right");
    expect(selected(loaded)).toBe(1);
    expect(view(loaded).traced).toBe(true);
    expect(about(selectedFrame)).toBe("#1 Root · depends on 0 · blocks 3");
    expect(cardBackground(setup, "▌ Root")).toBe(DARK.colours.planCardSelected);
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
    // Clicking on a cue cell does not select an occluded card underneath.
    const beforeClick = selected(loaded);
    const cueRow = rowOf(mid, "«");
    const cueCol = columnOf(lineWith(mid, "«"), "«");
    await step(setup, () => setup.mockMouse.click(cueCol, cueRow));
    expect(selected(loaded)).toBe(beforeClick);
  });

  test("at 80x24: an outside card with a long title keeps outside the plan and trace counts", async () => {
    const longTitle =
      "A remarkably long upstream dependency title that would otherwise cut off the outside label";
    const loaded = await planProject(
      [
        { title: longTitle, status: "Done" },
        { title: "Downstream", status: "To do", dependsOn: [1] },
      ],
      { name: "Launch", include: { tickets: [2] } },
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
    expect(cardBackground(setup, "▌ Lower")).toBe(DARK.colours.planCardSelected);
  });

  test("a move routes no edge again: it restyles the ones routed for the density", async () => {
    const loaded = await planProject(DIAMOND);
    const { arrow, press } = await openPlan(loaded);
    const routed = spyOn(routing, "routeEdges");
    const styled = spyOn(routing, "edgeCells");
    try {
      await arrow("right");
      await arrow("right");
      expect(routed).not.toHaveBeenCalled();
      expect(styled).toHaveBeenCalledTimes(2);
      await press("-");
      expect(routed).toHaveBeenCalledTimes(1);
      await arrow("down");
      expect(routed).toHaveBeenCalledTimes(1);
    } finally {
      routed.mockRestore();
      styled.mockRestore();
    }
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
    await step(setup, () => setup.mockMouse.click(lower.x, lower.y + 2));
    expect(selected(loaded)).toBeNull();
    const clicked = await step(setup, () => setup.mockMouse.click(next.x, next.y));
    expect(selected(loaded)).toBe(4);
    expect(view(loaded).traced).toBe(true);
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
    expect(view(loaded).traced).toBe(false);
    expect(selected(loaded)).toBeNull();
    expect(about(cleared)).toBe("");
    expect(lines(cleared).slice(2).join("\n")).not.toContain("━");
    expect(cardBackground(setup, "▌ Upper")).not.toBe(DARK.colours.planCardSelected);
    expect(footer(cleared)).toContain("esc Back");
    expect(footer(cleared)).not.toContain("Open");
    await pressEscape();
    expect(screens()).toEqual(["plans"]);
  });

  test("opens at the densest density that fits, and - + = and 0 change it", async () => {
    const loaded = await planProject(DIAMOND);
    const { press, frame } = await openPlan(loaded);
    const density = () => densityOf(shown(loaded).graph, view(loaded));
    expect(density()).toBe("normal");
    expect(frame).toContain("▌ ● #1 · done");
    expect(await press("-")).toContain("▌ ● #1 Root");
    expect(density()).toBe("compact");
    const mini = await press("-");
    expect(density()).toBe("mini");
    expect(mini).toContain("▌#1 ");
    expect(mini.split("\n").slice(4).join("\n")).not.toContain("Root");
    // Mini is the smallest.
    await press("-");
    expect(density()).toBe("mini");
    await press("+");
    expect(density()).toBe("compact");
    await press("=");
    expect(density()).toBe("normal");
    await press("-");
    await press("-");
    await press("0");
    expect(density()).toBe("normal");
    expect(view(loaded).density).toBeNull();
  });

  test("a large plan that fits at no density opens at compact (the middle density), and - zooms to mini", async () => {
    const wide = await planProject(WIDE_AND_TALL);
    const { press } = await openPlan(wide);
    const { graph, view: wideView } = shown(wide);
    expect(densityOf(graph, wideView)).toBe("compact");
    const size = wideView.size;
    expect(size).not.toBeNull();
    expect(fitDensity(graph, size?.width ?? 0, size?.height ?? 0)).toBe("compact");
    await press("-");
    expect(densityOf(graph, view(wide))).toBe("mini");

    const diamond = await planProject(DIAMOND);
    const { frame } = await openPlan(diamond, { width: 90, height: 24 });
    expect(densityOf(shown(diamond).graph, view(diamond))).toBe("compact");
    expect(frame).toContain("▌ ● #1 Root");
  });

  test("the wheel pans by whole cells, summing a burst; shift and the arrows pan too", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    const { setup, frame } = await openPlan(loaded);
    const row = rowOf(frame, "▌ ▷ #15 ");
    const y = row;
    const x = 20;
    const scroll = (direction: "up" | "down" | "left" | "right", times = 1, shift = false) =>
      step(setup, async () => {
        for (let i = 0; i < times; i++) {
          await setup.mockMouse.scroll(x, y, direction, { modifiers: { shift } });
        }
      });
    // One event is three quarters of a row: no whole cell yet.
    await scroll("down");
    expect(view(loaded).top).toBe(0);
    // The burst's four events together make three rows.
    const down = await scroll("down", 3);
    expect(view(loaded).top).toBe(3);
    expect(rowOf(down, "▌ ▷ #15 ")).toBe(row - 3);
    expect(view(loaded).wheelY).toBe(0);
    // Sideways, an event is two columns; shift turns the wheel sideways.
    await scroll("right");
    expect(view(loaded).left).toBe(2);
    await scroll("down", 1, true);
    expect(view(loaded).left).toBe(4);
    // The pan stops at the plan's edge.
    await scroll("up", 20);
    expect(view(loaded).top).toBe(0);
    await scroll("left", 10);
    expect(view(loaded).left).toBe(0);

    // A shift+arrow pans a fifth of the view (20 columns wide, 4 rows tall at 101x24).
    const shift = (direction: "up" | "down" | "left" | "right") =>
      step(setup, () => setup.mockInput.pressArrow(direction, { shift: true }));
    await shift("right");
    expect(view(loaded).left).toBe(20);
    await shift("down");
    expect(view(loaded).top).toBe(4);
    await shift("left");
    await shift("up");
    expect(view(loaded)).toMatchObject({ left: 0, top: 0 });
    // Panning moves no selection.
    expect(selected(loaded)).toBeNull();
  });

  test("a move to a card out of sight pans to it", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    const { arrow } = await openPlan(loaded);
    for (let i = 0; i < 12; i++) await arrow("right");
    expect(selected(loaded)).toBe(12);
    expect(view(loaded).left).toBeGreaterThan(0);
    const frame = await arrow("down");
    expect(frame).toContain(`#${selected(loaded)} `);
  });

  test("e opens the plan form on the plan", async () => {
    const loaded = await planProject(DIAMOND);
    const { press, screens } = await openPlan(loaded);
    await press("e");
    expect(screens()).toEqual(["plans", "plan", "plan-form"]);
    expect(loaded.app.getState().screens.at(-1)?.planId).toBe(storedPlan(loaded)?.id ?? -1);
  });
});

describe("removing a ticket", () => {
  test("of one included by id drops it from the include list, after asking", async () => {
    const loaded = await planProject(DIAMOND, { name: "Launch", include: { tickets: [1, 2, 3] } });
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
    expect(storedPlan(loaded)).toMatchObject({
      include: { tickets: [1, 2] },
      exclude: { tickets: [] },
    });
    expect(loaded.app.getState().notice).toBe('#3 removed from plan "Launch"');
    expect(frame).not.toContain("Lower");
    // The next card in layout order takes the selection.
    expect(selected(loaded)).toBe(2);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ include: { tickets: [1, 2] } });
  });

  test("of one in by its milestone adds it to the exclude list", async () => {
    const loaded = await ticketsProject(
      DIAMOND.map((ticket) => ({ ...ticket, milestone: "Alpha" })),
      [],
      ["Alpha"],
    );
    await createPlan(loaded.handle, { name: "Launch", include: { milestones: ["Alpha"] } });
    await loaded.app.actions.refresh();
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await page.press("x");
    await focusConfirm(page.setup);
    await page.enter();
    const frame = await page.wait(() => storedPlan(loaded)?.exclude.tickets.length === 1);
    expect(storedPlan(loaded)).toMatchObject({
      include: { tickets: [], milestones: ["Alpha"] },
      exclude: { tickets: [4], milestones: [] },
    });
    expect(frame).not.toContain("Next");
    // Next was the last card: the one before it takes the selection.
    expect(selected(loaded)).toBe(3);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ exclude: { tickets: [4] } });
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
    await runElsewhere(loaded, ["plan", "rename", "Launch", "Renamed"]);
    await focusConfirm(page.setup);
    await page.enter();
    const frame = await page.wait(() => storedPlan(loaded)?.name === "Renamed");
    expect(loaded.app.getState().notice).toBe(
      'plan "Launch" changed elsewhere and was read again; nothing was removed',
    );
    expect(storedPlan(loaded)).toMatchObject({ exclude: { tickets: [] } });
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(lines(frame)[2]).toContain(" Renamed ");
    expect(selected(loaded)).toBe(2);
    expect(await cliPlan(loaded, "Renamed")).toMatchObject({ exclude: { tickets: [] } });
  });

  test("a ticket deleted elsewhere is read away, and the notice says so", async () => {
    const loaded = await ticketsProject(
      DIAMOND.map((ticket) => ({ ...ticket, milestone: "Alpha" })),
      [],
      ["Alpha"],
    );
    await createPlan(loaded.handle, { name: "Launch", include: { milestones: ["Alpha"] } });
    await loaded.app.actions.refresh();
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await page.press("x");
    // The plan's lists do not name #4, so the delete leaves its etag as the view drew it.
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
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ exclude: { tickets: [] } });
  });

  test("the last ticket a plan includes is not removed, and the full notice fits at 80 columns", async () => {
    const loaded = await planProject(DIAMOND, { name: "Launch", include: { tickets: [2] } });
    const before = storedPlan(loaded);
    const page = await openPlan(loaded, { width: 80, height: 24 });
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(2);
    const frame = await page.press("x");
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(loaded.app.getState().notice).toBe(LAST_INCLUDE_NOTICE);
    expect(frame).toContain(LAST_INCLUDE_NOTICE);
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(storedPlan(loaded)).toBe(before);
    expect(await cliPlan(loaded, "Launch")).toMatchObject({ include: { tickets: [2] } });
  });

  test("an outside card can be selected and traced, and x on it does nothing", async () => {
    // Upper and Next are the plan; Root, which Upper waits for, is drawn outside it.
    const loaded = await planProject(DIAMOND, { name: "Launch", include: { tickets: [2, 4] } });
    const page = await openPlan(loaded);
    const frame = await page.arrow("right");
    expect(selected(loaded)).toBe(1);
    expect(shown(loaded).graph.nodes.get(1)?.outside).toBe(true);
    expect(about(frame)).toBe("#1 Root · outside the plan · depends on 0 · blocks 2");
    expect(frame).toContain("╎ ● #1 · outside");
    expect(footer(frame)).not.toContain("Remove");
    const before = storedPlan(loaded);
    await page.press("x");
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(storedPlan(loaded)).toBe(before);
    await page.arrow("right");
    expect(selected(loaded)).toBe(2);
    expect(footer(await step(page.setup))).toContain("x Remove");
  });
});

describe("refresh", () => {
  test("after an outside CLI write, the plan is drawn as it is now", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await runElsewhere(loaded, ["plan", "update", "Launch", "--exclude", "3"]);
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
    await runElsewhere(loaded, ["plan", "delete", "Launch"]);
    const frame = await page.refresh();
    expect(page.screens()).toEqual(["plans"]);
    expect(loaded.app.getState().notice).toBe('plan "Launch" was deleted');
    expect(frame).toContain("No plans");
  });

  test("a plan that shrinks keeps its pan inside it: a click and a pan act on what is drawn", async () => {
    const loaded = await planProject(WIDE_AND_TALL);
    const page = await openPlan(loaded);
    const { setup } = page;
    await step(setup, async () => {
      for (let i = 0; i < 100; i++) await setup.mockMouse.scroll(20, 10, "down");
    });
    expect(view(loaded).top).toBe(45);
    // 12 loose tickets stay: 13 rows of cards, nine more than the view shows.
    const loose = Array.from({ length: 18 }, (_, i) => i + 13).join(",");
    await runElsewhere(loaded, ["plan", "update", "Launch", "--exclude", loose]);
    const frame = await page.refresh();
    expect(view(loaded).top).toBe(9);
    const at = rowOf(frame, "▌ ▷ #35 ");
    await step(setup, () =>
      setup.mockMouse.click(columnOf(lineWith(frame, "▌ ▷ #35 "), "▌ ▷ #35 ") + 2, at),
    );
    expect(selected(loaded)).toBe(35);
    await step(setup, () => setup.mockInput.pressArrow("up", { shift: true }));
    expect(view(loaded).top).toBe(5);
  });

  test("a selected card that leaves the plan hands the selection to the first card", async () => {
    const loaded = await planProject(DIAMOND);
    const page = await openPlan(loaded);
    await page.arrow("right");
    await page.arrow("right");
    await page.arrow("right");
    expect(selected(loaded)).toBe(4);
    await runElsewhere(loaded, ["plan", "update", "Launch", "--exclude", "4"]);
    const frame = await page.refresh();
    expect(selected(loaded)).toBe(1);
    expect(about(frame)).toBe("#1 Root · depends on 0 · blocks 2");
  });
});
