import { afterEach, describe, expect, test } from "bun:test";
import type { NewTicket } from "../../../src/core/entities/ticket.ts";
import { shownPlan } from "../../../src/tui/plans/plan-commands.ts";
import { shownCard } from "../../../src/tui/state/plan-view.ts";
import { footerOf } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, screenKinds } from "../state/helpers.ts";
import { cliJson, idArg, mountTickets, runElsewhere, ticketsProject } from "../tickets/helpers.tsx";
import { lineWith } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Root is outside Alpha, and Upper and Lower in it wait for it; Other is in Beta. */
const TICKETS: readonly NewTicket[] = [
  { title: "Root", status: "Done" },
  { title: "Upper", status: "In progress", dependsOn: [1], milestone: "Alpha" },
  { title: "Lower", status: "To do", dependsOn: [1], milestone: "Alpha" },
  { title: "Other", status: "To do", milestone: "Beta" },
];

/** The app over Alpha's plan, opened with p from Alpha's screen. */
async function openMilestonePlan(loaded: LoadedApp) {
  const mounted = await mountTickets(mount, loaded, { width: 100, height: 24 });
  const { setup } = mounted;
  await step(setup, () => loaded.app.actions.showPage("milestones"));
  const milestoneFrame = await mounted.enter();
  const frame = await mounted.press("p");
  const screens = () => screenKinds(loaded);
  return { ...mounted, milestoneFrame, frame, screens };
}

/** The line of the plan's name, which the legend shares. */
function nameLine(frame: string): string {
  return lineWith(frame, "● done · ");
}

function selected(loaded: LoadedApp): number | null {
  const shown = shownPlan(loaded.app);
  return shown === undefined ? null : shownCard(shown.graph, shown.view);
}

describe("a milestone's plan", () => {
  test("p on the milestone screen lays out its tickets and their outside dependencies, and stores no plan", async () => {
    const loaded = await ticketsProject(TICKETS, [], ["Alpha", "Beta"]);
    const { milestoneFrame, frame, screens, pressEscape } = await openMilestonePlan(loaded);
    expect(footerOf(milestoneFrame)).toContain("p Plan");
    expect(screens()).toEqual(["milestones", "milestone", "plan"]);
    expect(frame).toContain("Alpha plan");
    expect(nameLine(frame)).toMatch(/^ +Alpha plan +● done/);
    expect(frame).toContain("╎ ● #1 · outside");
    expect(frame).toContain("▌ Upper");
    expect(frame).toContain("▌ Lower");
    expect(frame).not.toContain("Other");
    expect(footerOf(frame)).not.toContain("Edit");
    expect(loaded.app.getState().project?.plans).toEqual([]);
    expect(await cliJson(loaded, ["plan", "list"])).toEqual([]);
    await pressEscape();
    expect(screens()).toEqual(["milestones", "milestone"]);
  });

  test("p on the Milestones page opens the plan of the milestone under the cursor, which stays selected", async () => {
    const loaded = await ticketsProject(TICKETS, [], ["Alpha", "Beta"]);
    const mounted = await mountTickets(mount, loaded, { width: 100, height: 24 });
    await step(mounted.setup, () => loaded.app.actions.showPage("milestones"));
    const pageFrame = await mounted.arrow("down");
    expect(footerOf(pageFrame)).toContain("p Plan");
    const frame = await mounted.press("p");
    expect(screenKinds(loaded)).toEqual(["milestones", "plan"]);
    expect(frame).toContain("Beta plan");
    expect(frame).toContain("▌ Other");
    expect(frame).not.toContain("Upper");
    expect(loaded.app.getState().project?.plans).toEqual([]);
    const back = await mounted.pressEscape();
    expect(screenKinds(loaded)).toEqual(["milestones"]);
    expect(lineWith(back, "›")).toContain("Beta");
  });

  test("offers neither remove nor edit: x and e change nothing", async () => {
    const loaded = await ticketsProject(TICKETS, [], ["Alpha", "Beta"]);
    const { arrow, press, screens } = await openMilestonePlan(loaded);
    await arrow("right");
    await arrow("right");
    expect(selected(loaded)).toBe(2);
    const frame = await press("x");
    expect(footerOf(frame)).not.toContain("Remove");
    await press("e");
    expect(screens()).toEqual(["milestones", "milestone", "plan"]);
    expect(loaded.app.getState().project?.tickets.find((t) => t.id === 2)?.milestone).toBe("Alpha");
  });

  test("a refresh draws the milestone's tickets as they are now, under its new name", async () => {
    const loaded = await ticketsProject(TICKETS, [], ["Alpha", "Beta"]);
    const { refresh, screens } = await openMilestonePlan(loaded);
    await runElsewhere(loaded, ["ticket", "update", "4", "--milestone", "Alpha"]);
    await runElsewhere(loaded, [
      "milestone",
      "rename",
      await idArg(loaded, "milestone", "Alpha"),
      "Launch",
    ]);
    const frame = await refresh();
    expect(screens()).toEqual(["milestones", "milestone", "plan"]);
    expect(nameLine(frame)).toMatch(/^ +Launch plan +● done/);
    expect(frame).toContain("▌ Other");
  });

  test("closes with the milestone's screen when the milestone is deleted elsewhere, saying so", async () => {
    const loaded = await ticketsProject(TICKETS, [], ["Alpha", "Beta"]);
    const { refresh, screens } = await openMilestonePlan(loaded);
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Alpha")]);
    await refresh();
    expect(screens()).toEqual(["milestones"]);
    expect(loaded.app.getState().notice).toBe('milestone "Alpha" was deleted');
  });
});
