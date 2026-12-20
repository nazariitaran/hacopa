import { afterEach, describe, expect, test } from "bun:test";
import type { MilestoneRecord } from "../../../src/core/entities/milestone.ts";
import type { NewTicket } from "../../../src/core/entities/ticket.ts";
import { updateMilestone } from "../../../src/service/milestones.ts";
import { createPlan, updatePlan } from "../../../src/service/plans.ts";
import { footerOf } from "../commands/harness.tsx";
import { tabToField, until } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import {
  cliJson,
  idArg,
  idOf,
  mountTickets,
  runElsewhere,
  ticketsProject,
} from "../tickets/helpers.tsx";
import { lines, rowOf } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

const TICKETS: readonly NewTicket[] = [
  { title: "Root", status: "Done" },
  { title: "Upper", status: "In progress", dependsOn: [1], milestone: "Alpha" },
  { title: "Lower", status: "To do", dependsOn: [1], milestone: "Alpha" },
  { title: "Other", status: "To do", milestone: "Beta" },
];

const LONG = Array.from({ length: 30 }, (_, n) => `Line ${n + 1} of the goal.`).join("\n\n");

/** Alpha and Beta; Launch holds Alpha and Bare holds Beta, neither described unless asked. */
async function project(
  described: { milestone?: string; plan?: string } = {},
): Promise<LoadedApp & { ids: number[]; launch: number }> {
  const loaded = await ticketsProject(TICKETS, [], ["Alpha", "Beta"]);
  const launch = await createPlan(loaded.handle, {
    name: "Launch",
    filter: 'milestone = "Alpha"',
    description: described.plan ?? null,
  });
  await createPlan(loaded.handle, { name: "Bare", filter: 'milestone = "Beta"' });
  if (described.milestone !== undefined) {
    const alpha = await idOf(loaded.handle, "milestone", "Alpha");
    await updateMilestone(loaded.handle, alpha, { description: described.milestone });
  }
  await loaded.app.actions.refresh();
  return { ...loaded, launch: launch.id };
}

async function mountApp(loaded: LoadedApp, size = { width: 100, height: 30 }) {
  const mounted = await mountTickets(mount, loaded, size);
  const { setup } = mounted;
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  /** Moves focus to the form's field labelled `label`. */
  const field = (label: string) => tabToField(setup, label);
  const screens = () => screenKinds(loaded);
  const wait = (check: () => boolean) => until(setup, check);
  // A screen measures its rows on its first frame and fits its description to them on the next.
  const settled = async () => {
    await step(setup);
    return step(setup);
  };
  const press: typeof mounted.press = async (key, modifiers) => {
    await mounted.press(key, modifiers);
    return settled();
  };
  /** The milestone's screen, opened from the Milestones page. */
  const openMilestone = async (name: string) => {
    const milestones = loaded.app.getState().project?.milestones ?? [];
    const index = milestones.findIndex((each) => each.name === name);
    await step(setup, () => loaded.app.actions.showPage("milestones"));
    for (let n = 0; n < index; n++) await mounted.arrow("down");
    await mounted.enter();
    return settled();
  };
  /** The stored plan's screen, opened from the Plans page. */
  const openPlan = async (name: string) => {
    const plans = loaded.app.getState().project?.plans ?? [];
    const index = plans.findIndex((each) => each.name === name);
    await step(setup, () => loaded.app.actions.showPage("plans"));
    for (let n = 0; n < index; n++) await mounted.arrow("down");
    await mounted.enter();
    return settled();
  };
  return { ...mounted, press, type, field, screens, wait, openMilestone, openPlan };
}

function milestone(loaded: LoadedApp, name: string): MilestoneRecord | undefined {
  return loaded.app.getState().project?.milestones.find((each) => each.name === name);
}

function focusedText(setup: Mounted): string {
  const editor = setup.renderer.currentFocusedEditor as { plainText: string } | null;
  return editor?.plainText ?? "";
}

/** The rows the box whose top border holds `title` takes, borders included. */
function boxRows(frame: string, title: string): number {
  const shown = lines(frame);
  const top = rowOf(frame, `─${title}`);
  const column = (shown[top]?.indexOf(`─${title}`) ?? 0) - 1;
  const bottom = shown.findIndex((line, row) => row > top && line[column] === "└");
  return bottom - top + 1;
}

/** The columns the box whose top border holds `title` takes, borders included. */
function boxColumns(frame: string, title: string): number {
  const top = lines(frame)[rowOf(frame, `─${title}`)] ?? "";
  const left = top.indexOf(`─${title}`) - 1;
  return top.indexOf("┐", left) - left + 1;
}

/** `boxRows` of `title` in each of the four frames from `run` on that draws the box. */
async function boxRowsPerFrame(setup: Mounted, title: string, run: () => unknown) {
  const heights: number[] = [];
  let frame = await step(setup, run);
  for (let n = 0; n < 4; n++) {
    if (frame.includes(`─${title}`)) heights.push(boxRows(frame, title));
    frame = await step(setup);
  }
  return heights;
}

describe("the milestone screen", () => {
  test("with no description draws the tickets right under the progress and offers no d", async () => {
    const loaded = await project();
    const { openMilestone, press, screens } = await mountApp(loaded);
    const frame = await openMilestone("Alpha");
    expect(frame).not.toContain("Description");
    expect(rowOf(frame, "─Tickets")).toBe(rowOf(frame, "░") + 2);
    expect(footerOf(frame)).not.toContain("d Description");
    await press("d");
    expect(screens()).toEqual(["milestones", "milestone"]);
  });

  test("under 100 columns draws a short description as markdown, as tall as it is, above the tickets", async () => {
    const loaded = await project({ milestone: "Ship the **first** cut.\n\n- then rest" });
    const { openMilestone } = await mountApp(loaded, { width: 99, height: 30 });
    const frame = await openMilestone("Alpha");
    expect(frame).toContain("Ship the first cut.");
    expect(frame).not.toContain("**");
    expect(frame).toContain("• then rest");
    expect(boxRows(frame, "Description")).toBe(5);
    expect(rowOf(frame, "─Tickets")).toBe(rowOf(frame, "─Description") + 5);
    expect(frame).toContain("Upper");
    expect(footerOf(frame)).toContain("d Description");
  });

  test("from 100 columns draws the description right of the tickets, as tall as it is", async () => {
    const loaded = await project({ milestone: "Ship the **first** cut.\n\n- then rest" });
    const { openMilestone } = await mountApp(loaded, { width: 100, height: 30 });
    const frame = await openMilestone("Alpha");
    expect(rowOf(frame, "─Description")).toBe(rowOf(frame, "─Tickets"));
    const top = lines(frame)[rowOf(frame, "─Tickets")] ?? "";
    expect(top.indexOf("─Description")).toBeGreaterThan(top.indexOf("─Tickets"));
    expect(boxRows(frame, "Description")).toBe(5);
    expect(rowOf(frame, "─Tickets")).toBe(rowOf(frame, "░") + 2);
    expect(footerOf(frame)).toContain("d Description");
  });

  test("from 100 columns a long description is at most as tall as the tickets", async () => {
    const loaded = await project({ milestone: LONG });
    const { openMilestone } = await mountApp(loaded, { width: 100, height: 30 });
    const frame = await openMilestone("Alpha");
    expect(boxRows(frame, "Description")).toBe(boxRows(frame, "Tickets"));
    expect(frame).toContain("Line 1 of the goal.");
    expect(frame).not.toContain("Line 30 of the goal.");
  });

  for (const width of [99, 100]) {
    test(`at ${width} columns draws the description at its own height from the first frame it shows in`, async () => {
      const loaded = await project({ milestone: "Ship the **first** cut.\n\n- then rest" });
      const { setup } = await mountApp(loaded, { width, height: 30 });
      await step(setup, () => loaded.app.actions.showPage("milestones"));
      const tickets: number[] = [];
      let frame = await step(setup, () => setup.mockInput.pressEnter());
      const heights: number[] = [];
      for (let n = 0; n < 4; n++) {
        if (frame.includes("─Tickets")) tickets.push(boxColumns(frame, "Tickets"));
        if (frame.includes("─Description")) heights.push(boxRows(frame, "Description"));
        frame = await step(setup);
      }
      expect([...new Set(heights)]).toEqual([5]);
      expect(new Set(tickets).size).toBe(1);
    });
  }

  test("a blank description keeps one row inside its box", async () => {
    const loaded = await project({ milestone: "\n" });
    const { openMilestone } = await mountApp(loaded);
    const frame = await openMilestone("Alpha");
    expect(boxRows(frame, "Description")).toBe(3);
    expect(frame).toContain("Upper");
  });

  test("at 80x24 a long description takes at most a third of the rows, and the tickets show", async () => {
    const loaded = await project({ milestone: LONG });
    const { openMilestone } = await mountApp(loaded, { width: 80, height: 24 });
    const frame = await openMilestone("Alpha");
    // The page area is the 24 rows less the header, the notice and the footer.
    expect(boxRows(frame, "Description")).toBe(Math.floor(20 / 3));
    expect(frame).toContain("Line 1 of the goal.");
    expect(frame).not.toContain("Line 30 of the goal.");
    expect(frame).toContain("Upper");
    expect(frame).toContain("Lower");
    expect(footerOf(frame)).toContain("d Description");
  });

  test("d shows the whole description over the screen, and escape closes it", async () => {
    const loaded = await project({ milestone: LONG });
    const { openMilestone, press, pressEscape, screens, arrow, setup } = await mountApp(loaded);
    await openMilestone("Alpha");
    const frame = await press("d");
    expect(screens()).toEqual(["milestones", "milestone", "description"]);
    expect(frame).toContain("─Alpha");
    expect(frame).toContain("Line 1 of the goal.");
    for (let n = 0; n < 60; n++) await arrow("down");
    expect(await step(setup)).toContain("Line 30 of the goal.");
    await pressEscape();
    expect(screens()).toEqual(["milestones", "milestone"]);
    await press("d");
    await press("d");
    expect(screens()).toEqual(["milestones", "milestone"]);
  });
});

describe("the plan screen's d", () => {
  test("shows a stored plan's description over the plan, and escape gives the view back as it was", async () => {
    const loaded = await project({ plan: "# Why\n\nBecause **Alpha** ships first." });
    const { openPlan, press, pressEscape, screens, arrow } = await mountApp(loaded);
    let frame = await openPlan("Launch");
    expect(footerOf(frame)).toContain("d Description");
    const before = await arrow("right");
    frame = await press("d");
    expect(screens()).toEqual(["plans", "plan", "description"]);
    expect(frame).toContain("─Launch");
    expect(frame).toContain("Because Alpha ships first.");
    expect(frame).not.toContain("# Why");
    // The plan stays drawn around the overlay.
    expect(frame).toContain("▌ Upper");
    expect(await pressEscape()).toBe(before);
    expect(screens()).toEqual(["plans", "plan"]);
  });

  test("a milestone's plan shows the milestone's description", async () => {
    const loaded = await project({ milestone: "Alpha's own goal." });
    const { openMilestone, press, screens } = await mountApp(loaded);
    await openMilestone("Alpha");
    let frame = await press("p");
    expect(screens()).toEqual(["milestones", "milestone", "plan"]);
    expect(footerOf(frame)).toContain("d Description");
    frame = await press("d");
    expect(screens()).toEqual(["milestones", "milestone", "plan", "description"]);
    expect(frame).toContain("Alpha's own goal.");
  });

  test("draws a short description at its own height from the first frame it shows in", async () => {
    const loaded = await project({ milestone: "Alpha's own goal." });
    const { openMilestone, press, setup } = await mountApp(loaded);
    await openMilestone("Alpha");
    await press("p");
    const heights = await boxRowsPerFrame(setup, "Alpha", () => setup.mockInput.pressKey("d"));
    expect([...new Set(heights)]).toEqual([3]);
  });

  test("a short description with problems keeps one height from the first frame it shows in", async () => {
    const loaded = await project({ milestone: "See [[#98]] and [[#99]]." });
    const { openMilestone, press, setup } = await mountApp(loaded);
    await openMilestone("Alpha");
    await press("p");
    const heights = await boxRowsPerFrame(setup, "Alpha", () => setup.mockInput.pressKey("d"));
    expect(setup.captureCharFrame()).toContain("2 problems");
    expect([...new Set(heights)]).toEqual([4]);
  });

  test("d toggles the description: a second d closes it, as escape does", async () => {
    const loaded = await project({ milestone: "Alpha's own goal." });
    const { openMilestone, press, pressEscape, screens } = await mountApp(loaded);
    await openMilestone("Alpha");
    const before = await press("p");
    let frame = await press("d");
    expect(screens()).toEqual(["milestones", "milestone", "plan", "description"]);
    expect(footerOf(frame)).toContain("d Description");
    frame = await press("d");
    expect(screens()).toEqual(["milestones", "milestone", "plan"]);
    expect(frame).toBe(before);
    await press("d");
    await pressEscape();
    expect(screens()).toEqual(["milestones", "milestone", "plan"]);
  });

  test("is not offered without a description, and d does nothing", async () => {
    const loaded = await project({ milestone: "Only Alpha has one." });
    const { openPlan, press, screens } = await mountApp(loaded);
    const frame = await openPlan("Bare");
    expect(footerOf(frame)).not.toContain("Description");
    await press("d");
    expect(screens()).toEqual(["plans", "plan"]);
  });

  test("closes with its plan when the plan is deleted elsewhere, saying so", async () => {
    const loaded = await project({ plan: "Soon gone." });
    const { openPlan, press, refresh, screens } = await mountApp(loaded);
    await openPlan("Launch");
    await press("d");
    expect(screens()).toEqual(["plans", "plan", "description"]);
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Launch")]);
    await refresh();
    expect(screens()).toEqual(["plans"]);
    expect(loaded.app.getState().notice).toBe('plan "Launch" was deleted');
  });

  test("closes with its milestone when the milestone is deleted elsewhere", async () => {
    const loaded = await project({ milestone: "Soon gone." });
    const { openMilestone, press, refresh, screens } = await mountApp(loaded);
    await openMilestone("Alpha");
    await press("d");
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Alpha")]);
    await refresh();
    expect(screens()).toEqual(["milestones"]);
    expect(loaded.app.getState().notice).toBe('milestone "Alpha" was deleted');
  });

  test("shows a description changed elsewhere after a refresh", async () => {
    const loaded = await project({ plan: "Before." });
    const { openPlan, press, refresh } = await mountApp(loaded);
    await openPlan("Launch");
    await press("d");
    await updatePlan(loaded.handle, loaded.launch, { description: "After." });
    const frame = await refresh();
    expect(frame).toContain("After.");
    expect(frame).not.toContain("Before.");
  });
});

describe("the forms", () => {
  test("a new milestone's description is saved with it", async () => {
    const loaded = await project();
    const { press, type, field, wait, setup } = await mountApp(loaded);
    await step(setup, () => loaded.app.actions.showPage("milestones"));
    await press("n");
    await type("Gamma");
    await field("Description");
    await type("The third.");
    await press("s", { ctrl: true });
    await wait(() => milestone(loaded, "Gamma") !== undefined);
    expect(milestone(loaded, "Gamma")?.description).toBe("The third.");
    expect(await cliJson(loaded, ["milestone", "show", "Gamma"])).toMatchObject({
      description: "The third.",
    });
  });

  test("the edit form shows the description, and a cleared one is saved as none in the same write", async () => {
    const loaded = await project({ milestone: "Old goal." });
    const { press, field, wait, setup } = await mountApp(loaded);
    await step(setup, () => loaded.app.actions.showPage("milestones"));
    const before = milestone(loaded, "Alpha");
    const frame = await press("e");
    expect(frame).toContain("Old goal.");
    await field("Description");
    expect(focusedText(setup)).toBe("Old goal.");
    await press("END");
    for (let n = 0; n < "Old goal.".length; n++) await press("BACKSPACE");
    await press("s", { ctrl: true });
    await wait(() => milestone(loaded, "Alpha")?.description === null);
    expect(milestone(loaded, "Alpha")?.etag).not.toBe(before?.etag);
  });

  test("a description changed elsewhere makes the edit a conflict that asks", async () => {
    const loaded = await project({ milestone: "Old goal." });
    const { press, type, wait, setup } = await mountApp(loaded);
    await step(setup, () => loaded.app.actions.showPage("milestones"));
    await press("e");
    await runElsewhere(loaded, [
      "milestone",
      "describe",
      await idArg(loaded, "milestone", "Alpha"),
      "Theirs.",
    ]);
    await type("2");
    await press("s", { ctrl: true });
    await wait(() => setup.captureCharFrame().includes("Milestone changed"));
    expect(await cliJson(loaded, ["milestone", "show", "Alpha"])).toMatchObject({
      name: "Alpha",
      description: "Theirs.",
    });
  });

  test("a new plan's and an edited plan's description are saved", async () => {
    const loaded = await project();
    const { press, type, field, wait, setup, screens } = await mountApp(loaded);
    await step(setup, () => loaded.app.actions.showPage("plans"));
    await press("n");
    await type("Third");
    await field("Description");
    await type("Why it exists.");
    await press("s", { ctrl: true });
    const third = () => loaded.app.getState().project?.plans.find((p) => p.name === "Third");
    await wait(() => third() !== undefined);
    expect(third()?.description).toBe("Why it exists.");

    await wait(() => screens().at(-1) === "plans");
    const index = loaded.app.getState().project?.plans.findIndex((p) => p.name === "Third") ?? 0;
    await step(setup, () => loaded.app.actions.selectPlan(third()?.id ?? 0, index));
    await press("e");
    await field("Description");
    expect(focusedText(setup)).toBe("Why it exists.");
    await press("END");
    await type(" Still.");
    await press("s", { ctrl: true });
    await wait(() => third()?.description === "Why it exists. Still.");
    const listed = (await cliJson(loaded, ["plan", "list"])) as { name: string }[];
    expect(listed.find((plan) => plan.name === "Third")).toMatchObject({
      description: "Why it exists. Still.",
    });
  });
});
