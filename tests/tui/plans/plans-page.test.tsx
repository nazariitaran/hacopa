import { afterEach, describe, expect, test } from "bun:test";
import type { PlanRecord } from "../../../src/core/entities/plan.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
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

const LAUNCH = 'milestone = "Alpha"';

/**
 * Tickets 1, 2 and 5 in Alpha, 2 of them done; 3 in Beta, assigned; 4 in none. The plan Launch
 * holds Alpha; Everything, with lanes by assignee, has no filter and holds every ticket.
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
  await createPlan(loaded.handle, { name: "Launch", filter: LAUNCH });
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
  /** Moves focus to the form's field labelled `label`. */
  const field = (label: string, shift = false) => tabToField(setup, label, { shift });
  /** Types at the end of the focused field, which holds one line. */
  const append = async (text: string) => {
    await mounted.press("END");
    return type(text);
  };
  const save = () => mounted.press("s", { ctrl: true });
  /** Empties the focused text field, which holds one line. */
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
  const screens = () => screenKinds(loaded);
  const wait = (check: () => boolean) => until(setup, check);
  const closed = () => wait(() => screens().at(-1) === "plans");
  return {
    ...mounted,
    frame: await step(setup),
    type,
    append,
    field,
    save,
    clear,
    choose,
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
    expect(cells[bar]?.fg).toBe(HACOPA.colours.success);
    expect(cells[bar + 7]?.fg).toBe(HACOPA.colours.border);
    expect(cursorLine(frame)).toContain("Everything");
    expect(strayColours(setup.captureSpans(), HACOPA)).toEqual([]);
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
  test("n opens the form; the fields given are what the store holds, and the plan is selected", async () => {
    const loaded = await project();
    const [, , three = -1, four = -1, five = -1] = loaded.ids;
    const page = await mountPlans(loaded);
    let frame = await page.press("n");
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(frame).toContain("New plan");
    for (const label of ["Name", "Lanes", "Filter", "Description"]) {
      expect(rowOf(frame, label)).toBeGreaterThan(rowOf(frame, "New plan"));
    }
    expect(rowOf(frame, "Filter")).toBeLessThan(rowOf(frame, "Description"));
    expect(lineAfter(frame, "Lanes")).toContain("None");
    expect(lineAfter(frame, "Filter")).toContain("Every ticket");

    await page.type("Release");
    await page.field("Lanes");
    await page.choose(1);
    await page.field("Filter");
    const filter = `(milestone = "Alpha" or id in (${three}, ${four})) and id != ${five}`;
    await page.type(filter);
    frame = await page.save();
    frame = await page.closed();

    const created = plan(loaded, "Release");
    expect(created).toMatchObject({
      lanes: "assignee",
      filter,
      missing: [],
      tickets: 4,
      complete: 1,
    });
    expect(loaded.app.getState().plansPage.selected).toBe(created?.id ?? -1);
    expect(cursorLine(frame)).toMatch(/Release +[█░]{20} +1\/4/);
    expect(loaded.app.getState().notice).toBe('plan "Release" created');
    await expectCliAgrees(loaded);
  });

  test("a blank filter makes a plan of every ticket", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Filter");
    await page.type("  ");
    await page.save();
    await page.closed();
    expect(plan(loaded, "Release")).toMatchObject({ filter: null, tickets: 5 });
    await expectCliAgrees(loaded);
  });

  test("a filter that does not parse shows under the Filter field, keeps the form open and writes nothing", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Filter");
    await page.type('milestone = "Alpha" and');
    await page.save();
    const message = "plan filter, line 1, column";
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBeGreaterThan(rowOf(frame, "Filter"));
    expect(rowOf(frame, message)).toBeLessThan(rowOf(frame, "Description"));
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(loaded.app.getState().notice).toBeNull();
    expect(plan(loaded, "Release")).toBeUndefined();
    await expectCliAgrees(loaded);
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

  test("a filter naming a ticket deleted elsewhere shows its refusal under the Filter field; a fixed filter then saves", async () => {
    const loaded = await project();
    const page = await mountPlans(loaded);
    await page.press("n");
    await page.type("Release");
    await page.field("Filter");
    await page.type("id in (3, 4)");
    await runElsewhere(loaded, ["ticket", "delete", "4"]);
    await page.save();
    const message = "plan filter, line 1, column 11: ticket 4 does not exist";
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBeGreaterThan(rowOf(frame, "Filter"));
    expect(rowOf(frame, message)).toBeLessThan(rowOf(frame, "Description"));
    expect(plan(loaded, "Release")).toBeUndefined();
    await expectCliAgrees(loaded);
    await page.clear();
    await page.type("id = 3");
    await page.save();
    await page.closed();
    expect(plan(loaded, "Release")).toMatchObject({ filter: "id = 3", tickets: 1 });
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
    const filter = 'milestone = "Alpha" and id != 5';
    await runElsewhere(loaded, [
      "plan",
      "update",
      await idArg(loaded, "plan", "Launch"),
      "--filter",
      filter,
    ]);
    await loaded.app.actions.refresh();
    const { frame } = await editLaunch(loaded);
    expect(lineAfter(frame, "Name")).toContain("Launch");
    expect(lineAfter(frame, "Lanes")).toContain("None");
    expect(lineAfter(frame, "Filter")).toContain(filter);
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
      what: "the filter",
      field: "Filter",
      edit: async (page: Form) => {
        await page.clear();
        await page.type('milestone in ("Alpha", "Beta")');
      },
      stored: { filter: 'milestone in ("Alpha", "Beta")', tickets: 4 },
    },
    {
      what: "an exclusion added to the filter",
      field: "Filter",
      edit: (page: Form) => page.append(" and id != 5"),
      stored: { filter: 'milestone = "Alpha" and id != 5', tickets: 2 },
    },
    {
      what: "the filter emptied",
      field: "Filter",
      edit: (page: Form) => page.clear(),
      stored: { filter: null, tickets: 5 },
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

  test("a filter naming a milestone deleted elsewhere shows its refusal under the Filter field and writes nothing", async () => {
    const loaded = await project();
    const before = await cliPlans(loaded);
    const page = await editLaunch(loaded);
    await page.field("Filter");
    await page.append(' or milestone = "Gamma"');
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Gamma")]);
    await page.save();
    const message = 'milestone "Gamma" does not exist';
    const frame = await page.wait(() => page.setup.captureCharFrame().includes(message));
    expect(rowOf(frame, message)).toBeGreaterThan(rowOf(frame, "Filter"));
    expect(rowOf(frame, message)).toBeLessThan(rowOf(frame, "Description"));
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(await cliPlans(loaded)).toEqual(before);
  });

  test("a plan whose filter names a milestone deleted since saves its other changes, the filter as it was", async () => {
    const loaded = await project();
    await runElsewhere(loaded, ["milestone", "delete", await idArg(loaded, "milestone", "Alpha")]);
    await loaded.app.actions.refresh();
    const page = await editLaunch(loaded);
    expect(lineAfter(page.frame, "Filter")).toContain(LAUNCH);
    await page.field("Lanes");
    await page.choose(1);
    await page.save();
    await page.closed();
    expect(plan(loaded, "Launch")).toMatchObject({
      lanes: "assignee",
      filter: LAUNCH,
      missing: [{ field: "milestone", value: "Alpha" }],
      tickets: 0,
    });
    await expectCliAgrees(loaded);
  });

  test("a plan deleted elsewhere keeps the form and its values; the save says so, and the page drops it", async () => {
    const loaded = await project();
    const page = await editLaunch(loaded);
    await page.field("Filter");
    await page.clear();
    await page.type("id = 4");
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Launch")]);
    await page.save();
    const frame = await page.wait(
      () => loaded.app.getState().notice === 'plan "Launch" was deleted',
    );
    expect(loaded.app.getState().noticeKind).toBe("error");
    expect(page.screens()).toEqual(["plans", "plan-form"]);
    expect(lineAfter(frame, "Filter")).toContain("id = 4");
    expect(plans(loaded).map((each) => each.name)).toEqual(["Everything"]);
    await expectCliAgrees(loaded);
  });
});

/** What another process changed on Launch. */
const OUTSIDE = [
  {
    what: "a rename",
    change: async (loaded: LoadedApp) =>
      runElsewhere(loaded, ["plan", "rename", await idArg(loaded, "plan", "Launch"), "Renamed"]),
    stored: { name: "Renamed", filter: LAUNCH },
  },
  {
    what: "a change of its filter",
    change: async (loaded: LoadedApp) =>
      runElsewhere(loaded, [
        "plan",
        "update",
        await idArg(loaded, "plan", "Launch"),
        "--filter",
        'milestone = "Beta"',
      ]),
    stored: { name: "Launch", filter: 'milestone = "Beta"' },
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
    expect(plan(loaded, "Launch")).toMatchObject({ lanes: "assignee", filter: LAUNCH });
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
    expect(lineAfter(frame, "Filter")).toContain(outside.stored.filter);
    expect((await cliPlans(loaded)).find((each) => each.id === stored?.id)).toEqual(stored);
    await page.field("Filter");
    await page.append(" and id != 1");
    await page.save();
    await page.closed();
    expect(plan(loaded, outside.stored.name)).toMatchObject({
      lanes: "none",
      filter: `${outside.stored.filter} and id != 1`,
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

describe("at 80x24", () => {
  test("every field fits on one screen, and a filter over several lines shows them all", async () => {
    const loaded = await project();
    const filter = 'milestone = "Alpha"\n  and id != 5\n  or id = 4';
    await createPlan(loaded.handle, { name: "Big", filter });
    await loaded.app.actions.refresh();
    const page = await mountPlans(loaded, { width: 80, height: 24 });
    const frame = await page.press("e");
    for (const label of ["Name", "Lanes", "Filter", "Description", "[ Save ]", "[ Cancel ]"]) {
      expect(frame).toContain(label);
    }
    const filterRow = rowOf(frame, "Filter");
    expect(
      lines(frame)
        .slice(filterRow + 1, filterRow + 4)
        .join("\n"),
    ).toMatch(/milestone = "Alpha".*\n.*and id != 5.*\n.*or id = 4/);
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
    await runElsewhere(loaded, ["plan", "create", "Beta work", "--filter", 'milestone = "Beta"']);
    await runElsewhere(loaded, ["plan", "delete", await idArg(loaded, "plan", "Everything")]);
    const frame = await page.refresh();
    expect(plans(loaded).map((each) => each.name)).toEqual(["Beta work", "Launch"]);
    expect(lineWith(frame, "Beta work")).toMatch(/Beta work +[█░]{20} +0\/1 │/);
    expect(lineWith(frame, "Launch")).toMatch(/Launch +[█░]{20} +2\/2 │/);
    expect(plan(loaded, "Launch")?.filter).toBe('milestone = "First"');
    expect(frame).not.toContain("Everything");
    expect(cursorLine(frame)).toContain("Launch");
    await expectCliAgrees(loaded);
  });
});
