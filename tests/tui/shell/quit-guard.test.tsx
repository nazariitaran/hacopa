import { afterEach, describe, expect, test } from "bun:test";
import { docsProject, mountDocs } from "../docs/helpers.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp } from "../state/helpers.ts";
import { mountTickets, spread, ticketsProject, until } from "../tickets/helpers.tsx";
import { focusedButton } from "../widgets/helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

function kinds(loaded: LoadedApp): string[] {
  return loaded.app.getState().screens.map((screen) => screen.kind);
}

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
    expect(kinds(form.loaded)).toEqual(["tickets", "ticket-form"]);
  });

  test("q in the discard dialog does nothing", async () => {
    const form = await newTicketForm("Draft");
    await form.pressEscape();
    expect(kinds(form.loaded)).toEqual(["tickets", "ticket-form", "dialog"]);
    await form.press("q");
    expect(form.ran).toEqual([]);
    expect(kinds(form.loaded)).toEqual(["tickets", "ticket-form", "dialog"]);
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
    expect(kinds(form.loaded)).toEqual(["tickets", "ticket-form"]);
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
      () => kinds(loaded).at(-1) === "doc-editor" && setup.renderer.currentFocusedEditor !== null,
    );
    await step(setup, () => setup.mockInput.typeText("x"));
    await docs.pressEscape();
    expect(kinds(loaded)).toEqual(["docs", "doc-editor", "dialog"]);
    expect(focusedButton(setup)).toBe("[ Keep editing ]");
    await docs.press("q");
    expect(docs.ran).toEqual([]);
    expect(kinds(loaded)).toEqual(["docs", "doc-editor", "dialog"]);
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
    expect(kinds(loaded)).toEqual(["milestones", "dialog"]);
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
    expect(kinds(form.loaded)).toEqual(["tickets", "ticket-form"]);
    const { setup, app } = { setup: form.setup, app: form.loaded.app };
    await step(setup, () => app.actions.pushScreen("help"));
    const frame = await form.press("M", { shift: true });
    expect(frame).toContain("Leave the changes?");
    expect(focusedButton(setup)).toBe("[ Keep editing ]");
    await form.enter();
    expect(kinds(form.loaded)).toEqual(["tickets", "ticket-form", "help"]);
  });
});
