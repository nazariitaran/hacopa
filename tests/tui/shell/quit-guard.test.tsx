import { afterEach, describe, expect, test } from "bun:test";
import { docsProject, mountDocs } from "../docs/helpers.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, screenKinds } from "../state/helpers.ts";
import { mountTickets, spread, ticketsProject, until } from "../tickets/helpers.tsx";
import { columnOf, focusedButton, lines } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** A new ticket's form, its title typed when `title` is given, focus on the Status select. */
async function newTicketForm(title?: string) {
  const loaded = await ticketsProject(spread(1, ["To do"]));
  const mounted = await mountTickets(mount, loaded, { view: "table" });
  const { setup } = mounted;
  await mounted.press("n");
  await until(setup, () => setup.renderer.currentFocusedEditor !== null);
  if (title !== undefined) await step(setup, () => setup.mockInput.typeText(title));
  for (let i = 0; i < 2; i++) await step(setup, () => setup.mockInput.pressTab());
  expect(setup.renderer.currentFocusedEditor).toBeNull();
  const ctrlC = () => step(setup, () => setup.mockInput.pressCtrlC());
  return { ...mounted, loaded, ctrlC };
}

describe("quit with unsaved work", () => {
  test("q in a form does nothing, changed or not", async () => {
    const form = await newTicketForm("Draft");
    await form.press("q");
    expect(form.ran).toEqual([]);
    expect(screenKinds(form.loaded)).toEqual(["tickets", "ticket-form"]);
  });

  test("q in the discard dialog does nothing", async () => {
    const form = await newTicketForm("Draft");
    await form.pressEscape();
    expect(screenKinds(form.loaded)).toEqual(["tickets", "ticket-form", "dialog"]);
    await form.press("q");
    expect(form.ran).toEqual([]);
    expect(screenKinds(form.loaded)).toEqual(["tickets", "ticket-form", "dialog"]);
  });

  test("ctrl+c on a changed form asks, Keep editing focused; a second ctrl+c quits", async () => {
    const form = await newTicketForm("Draft");
    const frame = await form.ctrlC();
    expect(frame).toContain("Quit hacopa?");
    expect(focusedButton(form.setup)).toBe("[ Keep editing ]");
    expect(form.ran).toEqual([]);
    await form.ctrlC();
    expect(form.ran).toEqual(["quit"]);
  });

  test("enter in the quit question keeps editing", async () => {
    const form = await newTicketForm("Draft");
    await form.ctrlC();
    await form.enter();
    expect(form.ran).toEqual([]);
    expect(screenKinds(form.loaded)).toEqual(["tickets", "ticket-form"]);
  });

  test("ctrl+c on an unchanged form quits at once", async () => {
    const form = await newTicketForm();
    await form.ctrlC();
    expect(form.ran).toEqual(["quit"]);
  });

  test("Quit from the palette on a changed form asks, and quits on yes", async () => {
    const form = await newTicketForm("Draft");
    const { setup } = form;
    await form.press("k", { ctrl: true });
    await step(setup, () => setup.mockInput.typeText("Quit"));
    await form.enter();
    const frame = await step(setup);
    expect(frame).toContain("Quit hacopa?");
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    expect(focusedButton(setup)).toBe("[ Quit ]");
    await form.enter();
    expect(form.ran).toEqual(["quit"]);
  });

  test("in the page editor's discard dialog, q does nothing and ctrl+c asks", async () => {
    const loaded = await docsProject({ pages: [{ name: "Setup", body: "Old" }] });
    const docs = await mountDocs(mount, loaded);
    const { setup } = docs;
    await docs.press("e");
    await until(
      setup,
      () =>
        screenKinds(loaded).at(-1) === "doc-editor" && setup.renderer.currentFocusedEditor !== null,
    );
    await step(setup, () => setup.mockInput.typeText("x"));
    await docs.pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs", "doc-editor", "dialog"]);
    expect(focusedButton(setup)).toBe("[ Keep editing ]");
    await docs.press("q");
    expect(docs.ran).toEqual([]);
    expect(screenKinds(loaded)).toEqual(["docs", "doc-editor", "dialog"]);
    const frame = await step(setup, () => setup.mockInput.pressCtrlC());
    expect(frame).toContain("Quit hacopa?");
    expect(docs.ran).toEqual([]);
  });

  test.each([
    ["a changed form dialog asks on ctrl+c", "Beta", []],
    ["an unchanged form dialog quits on ctrl+c", "", ["quit"]],
  ])("%s", async (_, typed, ran) => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const mounted = await mountTickets(mount, loaded);
    const { setup } = mounted;
    await step(setup, () => loaded.app.actions.showPage("milestones"));
    await mounted.press("n");
    expect(screenKinds(loaded)).toEqual(["milestones", "dialog"]);
    await step(setup, () => setup.mockInput.typeText(typed));
    // Past the date and the description, onto the buttons.
    await step(setup, () => setup.mockInput.pressTab());
    await step(setup, () => setup.mockInput.pressTab());
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    await step(setup, () => setup.mockInput.pressTab());
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    const frame = await step(setup, () => setup.mockInput.pressCtrlC());
    expect(mounted.ran).toEqual(ran);
    if (ran.length === 0) expect(frame).toContain("Quit hacopa?");
  });

  test("a page key in a form does nothing; with unsaved work elsewhere it asks first", async () => {
    const form = await newTicketForm("Draft");
    await form.press("T", { shift: true });
    expect(screenKinds(form.loaded)).toEqual(["tickets", "ticket-form"]);
    const { setup, app } = { setup: form.setup, app: form.loaded.app };
    await step(setup, () => app.actions.pushScreen("help"));
    const frame = await form.press("M", { shift: true });
    expect(frame).toContain("Leave the changes?");
    expect(focusedButton(setup)).toBe("[ Keep editing ]");
    await form.enter();
    expect(screenKinds(form.loaded)).toEqual(["tickets", "ticket-form", "help"]);
  });

  test("a click on a page's tab asks before a changed form closes, and asks once", async () => {
    const form = await newTicketForm("Draft");
    const { setup, loaded } = form;
    const clickTab = (title: string) =>
      step(setup, () =>
        setup.mockMouse.click(columnOf(lines(setup.captureCharFrame())[0] ?? "", title), 0),
      );
    const asked = await clickTab("Milestones");
    expect(asked).toContain("Leave the changes?");
    expect(focusedButton(setup)).toBe("[ Keep editing ]");
    await clickTab("Plans");
    expect(screenKinds(loaded)).toEqual(["tickets", "ticket-form", "dialog"]);
    const kept = await form.enter();
    expect(screenKinds(loaded)).toEqual(["tickets", "ticket-form"]);
    expect(kept).toContain("Draft");
    await clickTab("Milestones");
    await step(setup, () => setup.mockInput.pressTab({ shift: true }));
    expect(focusedButton(setup)).toBe("[ Leave ]");
    await form.enter();
    expect(screenKinds(loaded)).toEqual(["milestones"]);
  });

  test("a click on a page's tab leaves an unchanged form at once", async () => {
    const form = await newTicketForm();
    const { setup } = form;
    const header = lines(setup.captureCharFrame())[0] ?? "";
    await step(setup, () => setup.mockMouse.click(columnOf(header, "Milestones"), 0));
    expect(screenKinds(form.loaded)).toEqual(["milestones"]);
  });

  test("the tab of the page a comment is drafted on keeps the draft and asks nothing; another tab asks", async () => {
    const loaded = await docsProject({ pages: [{ name: "Setup", body: "Old" }] });
    const docs = await mountDocs(mount, loaded);
    const { setup, app } = docs;
    const clickTab = (title: string) =>
      step(setup, () =>
        setup.mockMouse.click(columnOf(lines(setup.captureCharFrame())[0] ?? "", title), 0),
      );
    await docs.tab();
    await docs.press("v");
    await docs.press("c");
    await until(setup, () => setup.renderer.currentFocusedEditor !== null);
    await step(setup, () => setup.mockInput.typeText("Half a thought"));
    const same = await clickTab("Docs");
    expect(screenKinds(loaded)).toEqual(["docs"]);
    expect(same).toContain("Half a thought");
    await step(setup, () => app.actions.pushScreen("settings"));
    await clickTab("Docs");
    expect(screenKinds(loaded)).toEqual(["docs"]);
    expect(await clickTab("Plans")).toContain("Leave the changes?");
  });
});
