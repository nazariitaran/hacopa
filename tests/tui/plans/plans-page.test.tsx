import { afterEach, describe, expect, test } from "bun:test";
import type { PlanRecord } from "../../../src/core/plan/record.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { BAR_WIDTH } from "../../../src/tui/milestones/milestones-page.tsx";
import { footerOf } from "../commands/harness.tsx";
import { cursorLine, tabToField, until } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, logLines, screenKinds } from "../state/helpers.ts";
import { cliJson, idArg, mountTickets, runElsewhere, ticketsProject } from "../tickets/helpers.tsx";
import {
  cellColours,
  columnOf,
  focusConfirm,
  focusedButton,
  lines,
  lineWith,
  rowOf,
  strayColours,
} from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/**
 * Tickets 1, 2 and 5 in Alpha, 2 of them done; 3 in Beta, assigned; 4 in none. The plan Launch
 * includes Alpha; Everything, with lanes by assignee, has no filters and holds every ticket.
 */
async function project(): Promise<LoadedApp & { ids: number[] }> {
  const loaded = await ticketsProject(
    [
      { title: "One", status: "To do", milestone: "Alpha" },
      { title: "Two", status: "Done", milestone: "Alpha" },
      { title: "Three", status: "In progress", milestone: "Beta", assignee: "ana" },
      { title: "Four", status: "To do" },
      { title: "Five", status: "Backlog", milestone: "Alpha" },
    ],
    [],
    ["Alpha", "Beta", "Gamma"],
  );
  await createPlan(loaded.handle, { name: "Launch", include: { milestones: ["Alpha"] } });
  await createPlan(loaded.handle, { name: "Everything", lanes: "assignee" });
  await loaded.app.actions.refresh();
  return loaded;
}

/** The app over the Plans page, with the keys a test of it and of the form uses. */
async function mountPlans(loaded: LoadedApp, size = { width: 100, height: 30 }) {
  const mounted = await mountTickets(mount, loaded, size);
  const { setup } = mounted;
  await step(setup, () => loaded.app.actions.showPage("plans"));
  const type = (text: string) => step(setup, () => setup.mockInput.typeText(text));
  const tab = (shift = false) => step(setup, () => setup.mockInput.pressTab({ shift }));
  /** Moves focus to the form's field labelled `label`. */
  const field = (label: string, shift = false) => tabToField(setup, label, { shift });
  const save = () => mounted.press("s", { ctrl: true });
  /** Empties the focused text field. */
  const clear = async () => {
    const length = focusedText(setup).length;
    for (let i = 0; i < length; i++) await mounted.press("END");
    for (let i = 0; i < length; i++) await mounted.press("BACKSPACE");
  };
  /** Opens the focused select, moves `by` options and chooses the one there. */
  const choose = async (by: number) => {
    await mounted.enter();
    for (let i = 0; i < Math.abs(by); i++) await mounted.arrow(by > 0 ? "down" : "up");
    return mounted.enter();
  };
  /** Opens the focused picker, filters and toggles each query in turn, then confirms. */
  const pick = async (queries: readonly string[]) => {
    await mounted.enter();
    for (const query of queries) {
      await clear();
      if (query !== "") await type(query);
      await tab();
    }
    return mounted.enter();
  };
  /** Opens the focused picker, clicks the row of each text in turn, then confirms. */
  const clickPick = async (texts: readonly string[]) => {
    const opened = await mounted.enter();
    for (const text of texts) await mounted.click(text, rowOf(opened, "picked)") + 1);
    return mounted.enter();
  };
  const screens = () => screenKinds(loaded);
  const wait = (check: () => boolean) => until(setup, check);
  const closed = () => wait(() => screens().at(-1) === "plans");
  return {
    ...mounted,
    frame: await step(setup),
    type,
    tab,
    field,
    save,
    clear,
    choose,
    pick,
    clickPick,
    screens,
    wait,
    closed,
  };
}

function focusedText(setup: Mounted): string {
  const editor = setup.renderer.currentFocusedEditor as { plainText: string } | null;
  return editor?.plainText ?? "";
}

function plans(loaded: LoadedApp): readonly PlanRecord[] {
  return loaded.app.getState().project?.plans ?? [];
}

function plan(loaded: LoadedApp, name: string): PlanRecord | undefined {
  return plans(loaded).find((each) => each.name === name);
}

/** `hacopa plan list --json` as the CLI prints it. */
async function cliPlans(loaded: LoadedApp): Promise<PlanRecord[]> {
  return (await cliJson(loaded, ["plan", "list"])) as PlanRecord[];
}

/** `hacopa plan list --json` holds what the state holds. */
async function expectCliAgrees(loaded: LoadedApp): Promise<void> {
  expect(await cliPlans(loaded)).toEqual([...plans(loaded)]);
}

/** The line under the first one that holds `label`. */
function lineAfter(frame: string, label: string): string {
  return lines(frame)[rowOf(frame, label) + 1] ?? "";
}

describe("the Plans page", () => {
  test("is the header's fourth tab, and says how to create a plan in a project with none", async () => {
    const loaded = await ticketsProject([{ title: "One", status: "To do" }]);
    const { frame, press, screens } = await mountPlans(loaded);
    expect(lineWith(frame, "Tickets")).toMatch(/Milestones +Plans +Inbox$/);
    expect(screens()).toEqual(["plans"]);
    expect(frame).toContain("No plans: n makes one");
    const footer = footerOf(frame);
    expect(footer).toContain("n New");
    expect(footer).not.toContain("Edit");
    expect(footer).not.toContain("Delete");
    expect(footer).not.toContain("Open");
    // With nothing under the cursor, the keys that act on it do nothing.
    await press("e");
    await press("DELETE");
    await press("RETURN");
    expect(screens()).toEqual(["plans"]);
  });

  test("lists the plans by name, each with a bar and complete/tickets", async () => {
    const loaded = await project();
    const { frame, setup } = await mountPlans(loaded);
    expect(frame).not.toContain("Progress");
    expect(rowOf(frame, " Everything ")).toBeLessThan(rowOf(frame, " Launch "));
    expect(lineWith(frame, "Everything")).toMatch(/Everything +[█░]{20} +1\/5 │/);
    expect(lineWith(frame, "Launch")).toMatch(/Launch +[█░]{20} +1\/3 │/);
    // One of three is done: a third of the bar, in the success colour, the rest in the border's.
    const launch = lineWith(frame, "Launch");
    const bar = columnOf(launch, "█");
    expect(launch.slice(launch.indexOf("█"), launch.indexOf("█") + BAR_WIDTH)).toBe(
      `${"█".repeat(7)}${"░".repeat(13)}`,
    );
    const cells = cellColours(setup.captureSpans(), rowOf(frame, "Launch"));
    expect(cells[bar]?.fg).toBe(DARK.colours.success);
    expect(cells[bar + 7]?.fg).toBe(DARK.colours.border);
    expect(cursorLine(frame)).toContain("Everything");
    expect(strayColours(setup.captureSpans(), DARK)).toEqual([]);
  });

  test("the Plans command of the palette opens the page", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await step(page.setup, () => loaded.app.actions.showPage("tickets"));
    await page.press("k", { ctrl: true });
    await page.type("plans");
    await page.enter();
    const frame = await page.wait(() => page.screens().at(-1) === "plans");
    expect(frame).toContain(" Everything ");
  });

  test("enter on a plan selects it and opens its view", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.arrow("down");
    await page.enter();
    expect(page.screens()).toEqual(["plans", "plan"]);
    const id = plan(loaded, "Launch")?.id ?? -1;
    expect(loaded.app.getState().plansPage.selected).toBe(id);
    expect(loaded.app.getState().screens.at(-1)?.planId).toBe(id);
  });

  test("a ticket's status changed elsewhere in the app shows in the count", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    const frame = await step(page.setup, () =>
      loaded.app.actions.changeTicketStatus(loaded.ids[0] ?? -1, "Done"),
    );
    expect(lineWith(frame, "Launch")).toMatch(/[█░]{20} +2\/3 │/);
    expect(lineWith(frame, "Everything")).toMatch(/[█░]{20} +2\/5 │/);
  });

  test("/ filters the plans by name, with a count; enter opens the plan under the cursor; escape leaves, then clears", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    const query = () => loaded.app.getState().plansPage.query;
    expect(lineWith(page.frame, "Filter")).toContain("2 plans");
    expect(footerOf(page.frame)).toContain("/ Filter");
    await page.press("/");
    await page.wait(() => page.setup.renderer.currentFocusedEditor !== null);
    const launch = await page.type("lau");
    expect(query()).toBe("lau");
    expect(lineWith(launch, "Filter")).toContain("1 of 2 plans");
    expect(cursorLine(launch)).toContain("Launch");
    expect(launch).not.toContain("Everything");
    expect(await page.type("x")).toContain("No plan matches the filter");
    await page.press("BACKSPACE");

    await page.enter();
    await page.enter();
    expect(page.screens()).toEqual(["plans", "plan"]);
    expect(loaded.app.getState().screens.at(-1)?.planId).toBe(plan(loaded, "Launch")?.id ?? -1);
    await page.pressEscape();
    expect(query()).toBe("lau");
    const cleared = await page.pressEscape();
    expect(query()).toBe("");
    expect(lineWith(cleared, "Filter")).toContain("2 plans");
  });

  test("a plan saved where the filter hides it clears the filter and is selected", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await step(page.setup, () => loaded.app.actions.queryPlans("lau"));
    await step(page.setup, () => loaded.app.actions.createPlan({ name: "Rollout" }));
    expect(loaded.app.getState().plansPage.query).toBe("");
    expect(cursorLine(await step(page.setup))).toContain("Rollout");
  });

  test("up and down in the filter field move the cursor over the rows it keeps", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("/");
    await page.wait(() => page.setup.renderer.currentFocusedEditor !== null);
    expect(cursorLine(await page.type("n"))).toContain("Everything");
    expect(cursorLine(await page.press("ARROW_DOWN"))).toContain("Launch");
    expect(cursorLine(await page.press("ARROW_DOWN"))).toContain("Launch");
    expect(cursorLine(await page.press("ARROW_UP"))).toContain("Everything");
    expect(loaded.app.getState().plansPage.query).toBe("n");
  });
});

describe("a new plan", () => {
  test("n opens the form; every field picked is what the store holds, and the plan is selected", async () => {
    const loaded = await project();
    const [, , three = -1, four = -1, five = -1] = loaded.ids;
    const page = await mountPlans(loaded);
    let frame = await page.press("n");
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(frame).toContain("New plan");
    for (const label of [
      "Name",
      "Lanes",
      "Include milestones",
      "Exclude milestones",
      "Include tickets",
      "Exclude tickets",
    ]) {
      expect(rowOf(frame, label)).toBeGreaterThan(rowOf(frame, "New plan"));
    }
    expect(lineAfter(frame, "Lanes")).toContain("None");
    expect(lineAfter(frame, "Include milestones")).toContain("None");
    expect(lineAfter(frame, "Include tickets")).toContain("None");

    await page.type("Release");
    await page.field("Lanes");
    await page.choose(1);
    await page.field("Include milestones");
    await page.pick(["Alpha"]);
    await page.field("Exclude milestones");
    await page.pick(["Beta"]);
    await page.field("Include tickets");
    await page.pick([`#${four}`, `#${three}`]);
    await page.field("Exclude tickets");
    await page.pick([`#${five}`]);
    frame = await page.save();
    frame = await page.closed();

    const created = plan(loaded, "Release");
    expect(created).toMatchObject({
      lanes: "assignee",
      include: { tickets: [three, four], milestones: ["Alpha"] },
      exclude: { tickets: [five], milestones: ["Beta"] },
      tickets: 4,
      complete: 1,
    });
    expect(loaded.app.getState().plansPage.selected).toBe(created?.id ?? -1);
    expect(cursorLine(frame)).toMatch(/Release +[█░]{20} +1\/4/);
    expect(loaded.app.getState().notice).toBe('plan "Release" created');
    await expectCliAgrees(loaded);
  });

  test("a click on a picker's row picks it, in every picker", async () => {
    const loaded = await project();
    const [, , three = -1, four = -1, five = -1] = loaded.ids;
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Include milestones");
    let frame = await page.clickPick(["Gamma", "Alpha"]);
    expect(lineAfter(frame, "Include milestones")).toContain("Alpha, Gamma");
    await page.field("Exclude milestones");
    frame = await page.clickPick(["Beta"]);
    expect(lineAfter(frame, "Exclude milestones")).toContain("Beta");
    await page.field("Include tickets");
    await page.clickPick([`#${four}`, `#${three}`]);
    await page.field("Exclude tickets");
    await page.clickPick([`#${five}`]);
    await page.save();
    await page.closed();
    expect(plan(loaded, "Release")).toMatchObject({
      include: { tickets: [three, four], milestones: ["Alpha", "Gamma"] },
      exclude: { tickets: [five], milestones: ["Beta"] },
    });
  });

  test("a picker opened again lists what it holds first, the cursor on the first of them", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Include milestones");
    await page.clickPick(["Gamma"]);
    const opened = await page.enter();
    const top = rowOf(opened, "picked)");
    expect(cursorLine(opened, top)).toContain("Gamma");
    expect(rowOf(opened, "Gamma")).toBeLessThan(rowOf(opened, "Alpha"));
  });

  test("enter in a picker with nothing ticked picks the row under the cursor, in every picker; the footer calls it Done", async () => {
    const loaded = await project();
    const [, , , four = -1, five = -1] = loaded.ids;
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Include milestones");
    await page.enter();
    let frame = await page.arrow("down");
    expect(footerOf(frame)).toStartWith("↑↓ Move  enter Done  tab Toggle  esc Close");
    frame = await page.enter();
    expect(lineAfter(frame, "Include milestones")).toContain("Beta");
    await page.field("Exclude milestones");
    await page.enter();
    await page.arrow("down");
    await page.arrow("down");
    frame = await page.enter();
    expect(lineAfter(frame, "Exclude milestones")).toContain("Gamma");
    await page.field("Include tickets");
    await page.enter();
    await page.type(`#${four}`);
    await page.enter();
    await page.field("Exclude tickets");
    await page.enter();
    await page.type(`#${five}`);
    await page.enter();
    await page.save();
    await page.closed();
    expect(plan(loaded, "Release")).toMatchObject({
      include: { tickets: [four], milestones: ["Beta"] },
      exclude: { tickets: [five], milestones: ["Gamma"] },
    });
  });

  test("enter with nothing ticked on a row the picker refuses does nothing, and neither does a click on it", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.field("Include milestones");
    await page.pick(["Alpha"]);
    await page.field("Exclude milestones");
    const opened = await page.enter();
    expect(lineWith(opened, "Alpha")).toContain("included");
    expect(cursorLine(opened, rowOf(opened, "picked)"))).toContain("Alpha");
    let frame = await page.enter();
    expect(page.screens().at(-1)).toBe("dialog");
    expect(frame).toContain("Exclude milestones (0 picked)");
    frame = await page.click("Alpha", rowOf(opened, "picked)") + 1);
    expect(frame).toContain("Exclude milestones (0 picked)");
    await page.pressEscape();
    expect(lineAfter(page.setup.captureCharFrame(), "Exclude milestones")).toContain("None");
  });

  test("once a row was toggled, enter keeps what is ticked, even nothing", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.field("Include milestones");
    await page.enter();
    await page.tab();
    await page.tab();
    const frame = await page.enter();
    expect(page.screens().at(-1)).toBe("plan-form");
    expect(lineAfter(frame, "Include milestones")).toContain("None");
  });

  test("an included milestone or ticket is marked included and cannot be picked to exclude", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.field("Include milestones");
    await page.pick(["Alpha"]);
    await page.field("Exclude milestones");
    const milestonePicker = await page.enter();
    expect(milestonePicker).toContain("Exclude milestones (0 picked)");
    expect(lineWith(milestonePicker, "Alpha")).toContain("included");
    // Toggling Alpha does nothing; Beta can still be picked.
    await page.tab();
    expect(page.setup.captureCharFrame()).toContain("Exclude milestones (0 picked)");
    await page.arrow("down");
    await page.tab();
    expect(page.setup.captureCharFrame()).toContain("Exclude milestones (1 picked)");
    await page.enter();

    await page.field("Include tickets");
    await page.pick(["#1"]);
    await page.field("Exclude tickets");
    const ticketPicker = await page.enter();
    expect(ticketPicker).toContain("Exclude tickets (0 picked)");
    expect(lineWith(ticketPicker, "#1")).toContain("included");
    await page.tab();
    expect(page.setup.captureCharFrame()).toContain("Exclude tickets (0 picked)");
    // Pick #2 to exclude, then verify Include tickets marks #2 excluded.
    await page.arrow("down");
    await page.tab();
    await page.enter();

    await page.field("Include tickets", true);
    const includeTicketPicker = await page.enter();
    expect(lineWith(includeTicketPicker, "#2")).toContain("excluded");
    // Unpicking #1 frees it for Exclude tickets.
    await page.tab();
    await page.enter();
    await page.field("Exclude tickets");
    const excludeAgain = await page.enter();
    expect(lineWith(excludeAgain, "#1")).not.toContain("included");
    await page.pressEscape();

    // Reverse check for milestones: Beta (excluded) is marked excluded in Include milestones.
    await page.field("Include milestones", true);
    const includeMilestonePicker = await page.enter();
    expect(lineWith(includeMilestonePicker, "Beta")).toContain("excluded");
    await page.pressEscape();
  });

  test("empty pickers say No milestones and No tickets in a project with neither", async () => {
    const loaded = await ticketsProject([]);
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.field("Include milestones");
    expect(await page.enter()).toContain("No milestones");
    await page.pressEscape();
    await page.field("Include tickets");
    expect(await page.enter()).toContain("No tickets");
    await page.pressEscape();
  });

  test("a taken name shows under the Name field, keeps the form open, writes nothing and logs no name", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("launch");
    await page.save();
    const message = 'a plan is already named "Launch"';
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "launch") + 1);
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(plans(loaded).map((each) => each.name)).toEqual(["Everything", "Launch"]);
    const logged = logLines(loaded.logText());
    expect(logged.some((line) => line.code === "name-taken")).toBe(true);
    expect(loaded.logText()).not.toContain("aunch");
    await expectCliAgrees(loaded);
  });

  test("a bad name shows under the Name field", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.save();
    const frame = await page.wait(() => page.setup.captureCharFrame().includes("plan name"));
    expect(rowOf(frame, "plan name")).toBe(rowOf(frame, "Name") + 2);
    expect(plans(loaded)).toHaveLength(2);
  });

  test("a picked ticket deleted elsewhere shows its refusal under its picker, and confirming the picker drops it", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Include tickets");
    await page.pick(["#4"]);
    await runElsewhere(loaded, ["ticket", "delete", "4"]);
    await page.save();
    const message = "ticket 4 does not exist";
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "Include tickets") + 2);
    expect(lineAfter(frame, "Include tickets")).toContain("#4 unknown ticket");
    expect(plan(loaded, "Release")).toBeUndefined();
    await expectCliAgrees(loaded);
    // Focus moved to Include tickets on refusal: opening and confirming drops the deleted ticket.
    await page.enter();
    await page.enter();
    await page.save();
    await page.closed();
    expect(plan(loaded, "Release")?.include.tickets).toEqual([]);
    await expectCliAgrees(loaded);
  });

  test("escape on a changed form asks, and discards on yes", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    const frame = await page.pressEscape();
    expect(frame).toContain("Discard the changes?");
    expect(await focusConfirm(page.setup, "Keep editing")).toBe("[ Discard ]");
    await page.enter();
    await page.closed();
    expect(plans(loaded)).toHaveLength(2);
  });
});

describe("an edit", () => {
  /** The form on Launch, opened by `e` on its row. */
  async function editLaunch(loaded: LoadedApp, size?: { width: number; height: number }) {
    const page = await mountPlans(loaded, size);
    await page.arrow("down");
    const frame = await page.press("e");
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(frame).toContain("Edit plan");
    return { ...page, frame };
  }

  test("opens on the plan's values", async () => {
    const loaded = await project();
    await runElsewhere(loaded, [
      "plan",
      "update",
      await idArg(loaded, "plan", "Launch"),
      "--include",
      "4",
      "--exclude",
      "5",
    ]);
    await loaded.app.actions.refresh();
    const { frame } = await editLaunch(loaded);
    expect(lineAfter(frame, "Name")).toContain("Launch");
    expect(lineAfter(frame, "Lanes")).toContain("None");
    expect(lineAfter(frame, "Include milestones")).toContain("Alpha");
    expect(lineAfter(frame, "Exclude milestones")).toContain("None");
    expect(lineAfter(frame, "Include tickets")).toContain("#4 Four");
    expect(lineAfter(frame, "Exclude tickets")).toContain("#5 Five");
  });

  type Form = Awaited<ReturnType<typeof editLaunch>>;

  /** Launch holds tickets 1, 2 and 5; each edit is made on the field labelled `field`. */
  const EDITS = [
    {
      what: "the lanes",
      field: "Lanes",
      edit: (page: Form) => page.choose(1),
      stored: { lanes: "assignee" },
    },
    {
      what: "a milestone included",
      field: "Include milestones",
      edit: (page: Form) => page.pick(["Beta"]),
      stored: { include: { tickets: [], milestones: ["Alpha", "Beta"] }, tickets: 4 },
    },
    {
      what: "a milestone included by a click",
      field: "Include milestones",
      edit: (page: Form) => page.clickPick(["Beta"]),
      stored: { include: { tickets: [], milestones: ["Alpha", "Beta"] }, tickets: 4 },
    },
    {
      what: "a milestone dropped by a click",
      field: "Include milestones",
      edit: (page: Form) => page.clickPick(["Alpha"]),
      stored: { include: { tickets: [], milestones: [] }, tickets: 5, complete: 1 },
    },
    {
      what: "a milestone made excluded",
      field: "Include milestones",
      edit: async (page: Form) => {
        await page.pick(["Alpha"]);
        await page.field("Exclude milestones");
        await page.pick(["Alpha"]);
      },
      stored: {
        include: { tickets: [], milestones: [] },
        exclude: { tickets: [], milestones: ["Alpha"] },
        tickets: 2,
        complete: 0,
      },
    },
    {
      what: "the included tickets",
      field: "Include tickets",
      edit: (page: Form) => page.pick(["#4"]),
      stored: { include: { tickets: [4], milestones: ["Alpha"] }, tickets: 4 },
    },
    {
      what: "the excluded tickets",
      field: "Exclude tickets",
      edit: (page: Form) => page.pick(["#5"]),
      stored: { exclude: { tickets: [5], milestones: [] }, tickets: 2 },
    },
  ];

  test.each(EDITS)(
    "a change of $what is saved, and leaves the rest as it was",
    async ({ field, edit, stored }) => {
      const loaded = await project();
      const before = plan(loaded, "Launch");
      const page = await editLaunch(loaded);
      await page.field(field);
      await edit(page);
      await page.save();
      const frame = await page.closed();
      const saved = plan(loaded, "Launch");
      expect(saved).toEqual({ ...before, ...stored, etag: saved?.etag } as PlanRecord);
      expect(saved?.etag).not.toBe(before?.etag);
      expect(cursorLine(frame)).toContain("Launch");
      expect(loaded.app.getState().notice).toBe('plan "Launch" saved');
      await expectCliAgrees(loaded);
    },
  );

  test("a rename is saved, and the list keeps it in name order", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.clear();
    await page.type("Alpha release");
    await page.save();
    const frame = await page.closed();
    expect(plans(loaded).map((each) => each.name)).toEqual(["Alpha release", "Everything"]);
    expect(cursorLine(frame)).toContain("Alpha release");
    await expectCliAgrees(loaded);
  });

  test("a save with no change closes the form and writes nothing", async () => {
    const loaded = await project();
    const before = plans(loaded);
    const page = await editLaunch(loaded);
    await page.save();
    await page.closed();
    expect(plans(loaded)).toBe(before);
    expect(await cliPlans(loaded)).toEqual([...before]);
  });

  test("an edit to a taken name shows under the Name field and writes nothing", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.clear();
    await page.type("EVERYTHING");
    await page.save();
    const message = 'a plan is already named "Everything"';
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "EVERYTHING") + 1);
    expect(plans(loaded).map((each) => each.name)).toEqual(["Everything", "Launch"]);
    await expectCliAgrees(loaded);
  });

  test("a picked ticket in Exclude tickets deleted elsewhere shows under that field", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.field("Exclude tickets");
    await page.pick(["#5"]);
    await runElsewhere(loaded, ["ticket", "delete", "5"]);
    await page.save();
    const message = "ticket 5 does not exist";
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBe(rowOf(frame, "Exclude tickets") + 2);
    await expectCliAgrees(loaded);
  });

  test("a plan deleted elsewhere keeps the form and its values; the save says so, and the page drops it", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.field("Include tickets");
    await page.pick(["#4"]);
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Launch")]);
    await page.save();
    const frame = await page.wait(
      () => loaded.app.getState().notice === 'plan "Launch" was deleted',
    );
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(lineAfter(frame, "Include tickets")).toContain("#4 Four");
    expect(plans(loaded).map((each) => each.name)).toEqual(["Everything"]);
    await expectCliAgrees(loaded);
  });

  test("a milestone deleted elsewhere is gone from the form after a refresh, and a save then writes", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.field("Include milestones");
    await page.pick(["Gamma"]);
    expect(lineAfter(page.setup.captureCharFrame(), "Include milestones")).toContain("Gamma");
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Gamma")]);
    const before = loaded.app.getState().project;
    await page.press("r", { ctrl: true });
    let frame = await page.wait(() => loaded.app.getState().project !== before);
    expect(lineAfter(frame, "Include milestones")).not.toContain("Gamma");
    await page.field("Lanes", true);
    await page.choose(1);
    await page.save();
    frame = await page.closed();
    expect(plan(loaded, "Launch")).toMatchObject({ lanes: "assignee" });
    await expectCliAgrees(loaded);
  });

  test("a milestone chosen in the form and deleted elsewhere: the save says so, and it drops from the field", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.field("Include milestones");
    await page.pick(["Gamma"]);
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Gamma")]);
    await page.save();
    const frame = await page.wait(() => loaded.app.getState().notice !== null);
    expect(lineAfter(frame, "Include milestones")).not.toContain("Gamma");
    expect(loaded.app.getState().notice).toContain('no milestone is named "Gamma"');
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    // Pruning the deleted milestone leaves the form unchanged, so Escape closes without asking.
    await page.pressEscape();
    await page.closed();
    expect(plan(loaded, "Launch")?.include.milestones).toEqual(["Alpha"]);
    await expectCliAgrees(loaded);
  });
});

/** What another process changed on Launch. */
const OUTSIDE = [
  {
    what: "a rename",
    change: async (loaded: LoadedApp) =>
      runElsewhere(loaded, ["plan", "rename", await idArg(loaded, "plan", "Launch"), "Renamed"]),
    stored: { name: "Renamed", milestones: ["Alpha"] },
  },
  {
    what: "a rename of its milestone by the CLI",
    change: async (loaded: LoadedApp) =>
      runElsewhere(loaded, [
        "milestone",
        "rename",
        await idArg(loaded, "milestone", "Alpha"),
        "First",
      ]),
    stored: { name: "Launch", milestones: ["First"] },
  },
] as const;

type Outside = (typeof OUTSIDE)[number];

/** The form on Launch with its lanes chosen as Assignee, saved after `outside`, with the dialog open. */
async function conflicted(outside: Outside) {
  const loaded = await project();
  const page = await mountPlans(loaded);
  await page.arrow("down");
  await page.press("e");
  await page.field("Lanes");
  await page.choose(1);
  await outside.change(loaded);
  const stored = (await cliPlans(loaded)).find((each) => each.name === outside.stored.name);
  expect(stored).toMatchObject({ lanes: "none" });
  await page.save();
  const frame = await page.wait(() => page.screens().at(-1) === "dialog");
  expect(frame).toContain("Plan changed");
  expect(focusedButton(page.setup)).toBe("[ Keep editing ]");
  return { loaded, page, stored };
}

describe.each(OUTSIDE)("the form after $what elsewhere", (outside) => {
  test('"Overwrite" stores the form\'s values', async () => {
    const { loaded, page } = await conflicted(outside);
    await page.arrow("left");
    await page.arrow("left");
    expect(focusedButton(page.setup)).toBe("[ Overwrite ]");
    await page.enter();
    await page.closed();
    expect(plan(loaded, "Launch")).toMatchObject({
      lanes: "assignee",
      include: { milestones: outside.stored.milestones },
    });
    expect(loaded.app.getState().notice).toBe('plan "Launch" saved');
    await expectCliAgrees(loaded);
  });

  test('"Reload" shows the stored values and writes nothing; a save then writes against them', async () => {
    const { loaded, page, stored } = await conflicted(outside);
    await page.arrow("left");
    expect(focusedButton(page.setup)).toBe("[ Reload ]");
    await page.enter();
    const frame = await page.wait(() => page.screens().at(-1) === "plan-form");
    expect(lineAfter(frame, "Name")).toContain(outside.stored.name);
    expect(lineAfter(frame, "Lanes")).toContain("None");
    expect(lineAfter(frame, "Include milestones")).toContain(outside.stored.milestones[0] ?? "");
    expect((await cliPlans(loaded)).find((each) => each.id === stored?.id)).toEqual(stored);
    await page.field("Include milestones");
    await page.pick([outside.stored.milestones[0] ?? ""]);
    await page.field("Exclude milestones");
    await page.pick([outside.stored.milestones[0] ?? ""]);
    await page.save();
    await page.closed();
    expect(plan(loaded, outside.stored.name)).toMatchObject({
      lanes: "none",
      include: { milestones: [] },
      exclude: { milestones: outside.stored.milestones },
    });
    await expectCliAgrees(loaded);
  });

  test('"Keep editing" writes nothing and goes back to the form as it was', async () => {
    const { loaded, page, stored } = await conflicted(outside);
    await page.enter();
    const frame = await page.wait(() => page.screens().at(-1) === "plan-form");
    expect(lineAfter(frame, "Lanes")).toContain("Assignee");
    expect((await cliPlans(loaded)).find((each) => each.id === stored?.id)).toEqual(stored);
    await page.save();
    expect(await page.wait(() => page.screens().at(-1) === "dialog")).toContain("Plan changed");
  });
});

describe("the form's conflict dialog", () => {
  test.each(["Reload", "Overwrite"])(
    'a plan deleted while it is open: "%s" says so, and the form keeps its values',
    async (choice) => {
      const { loaded, page } = await conflicted(OUTSIDE[0]);
      await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Renamed")]);
      await page.arrow("left");
      if (choice === "Overwrite") await page.arrow("left");
      expect(focusedButton(page.setup)).toBe(`[ ${choice} ]`);
      await page.enter();
      const notice = 'plan "Launch" was deleted';
      const frame = await page.wait(() => loaded.app.getState().notice === notice);
      expect(page.screens()).toEqual(["plans", "plan-form"]);
      expect(lineAfter(frame, "Lanes")).toContain("Assignee");
      expect(plans(loaded).map((each) => each.name)).toEqual(["Everything"]);
      await expectCliAgrees(loaded);
    },
  );
});

describe("deleting", () => {
  test("asks, and deletes on yes; the cursor stays on its row", async () => {
    const loaded = await project();
    const etags = loaded.app.getState().project?.tickets.map((ticket) => ticket.etag);
    const page = await mountPlans(loaded);
    let frame = await page.press("DELETE");
    expect(page.screens()).toEqual(["plans", "dialog"]);
    expect(frame).toContain("Delete plan");
    const body = rowOf(frame, "Delete Everything?");
    expect(lines(frame)[body + 2]).toContain("Its tickets stay as they are.");
    expect(await focusConfirm(page.setup)).toBe("[ Delete ]");
    await page.enter();
    frame = await page.wait(() => page.screens().length === 1 && plans(loaded).length === 1);
    expect(plans(loaded).map((each) => each.name)).toEqual(["Launch"]);
    expect(loaded.app.getState().notice).toBe('plan "Everything" deleted');
    expect(cursorLine(frame)).toContain("Launch");
    expect(loaded.app.getState().project?.tickets.map((ticket) => ticket.etag)).toEqual(etags);
    await expectCliAgrees(loaded);
  });

  test("backspace asks too; escape deletes nothing", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.arrow("down");
    const frame = await page.press("BACKSPACE");
    expect(frame).toContain("Delete Launch?");
    await page.pressEscape();
    expect(page.screens()).toEqual(["plans"]);
    expect(plans(loaded)).toHaveLength(2);
    await expectCliAgrees(loaded);
  });

  test("a plan deleted elsewhere: the delete says so, and the page drops it", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Everything")]);
    await page.press("DELETE");
    await focusConfirm(page.setup);
    await page.enter();
    await page.wait(() => loaded.app.getState().notice === 'plan "Everything" was deleted');
    expect(plans(loaded).map((each) => each.name)).toEqual(["Launch"]);
  });
});

describe("at 80x24 with many milestones", () => {
  test("all fields fit on one screen, and milestones are picked through the multiselect", async () => {
    const names = Array.from({ length: 20 }, (_, i) => `Milestone ${i + 1}`);
    const loaded = await ticketsProject([{ title: "One" }, { title: "Two" }], [], names);
    const [one = -1, two = -1] = loaded.ids;
    await createPlan(loaded.handle, {
      name: "Big",
      include: { tickets: [one], milestones: ["Milestone 1"] },
      exclude: { tickets: [two], milestones: ["Milestone 20"] },
    });
    await loaded.app.actions.refresh();
    const page = await mountPlans(loaded, { width: 80, height: 24 });
    const frame = await page.press("e");
    // Every field and both buttons fit inside 80x24 without scrolling.
    for (const label of [
      "Name",
      "Lanes",
      "Include milestones",
      "Exclude milestones",
      "Include tickets",
      "Exclude tickets",
      "Description",
      "[ Save ]",
      "[ Cancel ]",
    ]) {
      expect(frame).toContain(label);
    }
    expect(lineAfter(frame, "Include milestones")).toContain("Milestone 1");
    expect(lineAfter(frame, "Exclude milestones")).toContain("Milestone 20");
    expect(lineAfter(frame, "Include tickets")).toContain(`#${one} One`);
    expect(lineAfter(frame, "Exclude tickets")).toContain(`#${two} Two`);

    // Filter and pick Milestone 15 in Include milestones.
    await page.field("Include milestones");
    await page.pick(["Milestone 15"]);
    await page.save();
    await page.closed();
    expect(plan(loaded, "Big")?.include.milestones).toEqual(["Milestone 1", "Milestone 15"]);
    await expectCliAgrees(loaded);
  });
});

describe("a refresh after a write elsewhere", () => {
  test("shows the CLI's plans and counts, the cursor on its plan", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.arrow("down");
    await runElsewhere(loaded, ["ticket", "update", String(loaded.ids[0]), "--status", "Done"]);
    await runElsewhere(loaded, [
      "milestone",
      "rename",
      await idArg(loaded, "milestone", "Alpha"),
      "First",
    ]);
    await runElsewhere(loaded, ["ticket", "delete", String(loaded.ids[4])]);
    await runElsewhere(loaded, ["plan", "create", "Beta work", "--include-milestone", "Beta"]);
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Everything")]);
    const frame = await page.refresh();
    expect(plans(loaded).map((each) => each.name)).toEqual(["Beta work", "Launch"]);
    expect(lineWith(frame, "Beta work")).toMatch(/Beta work +[█░]{20} +0\/1 │/);
    expect(lineWith(frame, "Launch")).toMatch(/Launch +[█░]{20} +2\/2 │/);
    expect(plan(loaded, "Launch")?.include.milestones).toEqual(["First"]);
    expect(frame).not.toContain("Everything");
    expect(cursorLine(frame)).toContain("Launch");
    await expectCliAgrees(loaded);
  });
});
