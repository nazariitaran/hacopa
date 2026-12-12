import { afterEach, describe, expect, test } from "bun:test";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { STATUS_TOKENS } from "../../../src/core/themes/tokens.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { until } from "../frame.ts";
import { type Mounted, mountPerTest, step } from "../render.ts";
import { closeHandles, loadedApp, screenKinds } from "../state/helpers.ts";
import { cliJson, idArg } from "../tickets/helpers.tsx";
import { cellColours, columnOf, lines, rowOf } from "../widgets/helpers.tsx";
import { createDocs, type DocsSpec, docsProject, mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** The colours of the first cell of `text` on the first line that holds it. */
function cellOf(setup: Mounted, text: string) {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, text);
  const column = columnOf(lines(frame)[row] ?? "", text);
  return cellColours(setup.captureSpans(), row)[column];
}

/** Clicks the first cell of `text` on the first line that holds `line`. */
async function clickIn(setup: Mounted, line: string, text: string) {
  const frame = setup.captureCharFrame();
  const row = rowOf(frame, line);
  const column = columnOf(lines(frame)[row] ?? "", text);
  await step(setup, () => setup.mockMouse.click(column, row));
  return step(setup);
}

/** Twenty items, a line with a link, twenty more: the link is off screen until the page scrolls. */
function farLink(link: string): string {
  const items = (from: number) =>
    Array.from({ length: 20 }, (_, n) => `- Item ${from + n}`).join("\n");
  return `${items(1)}\n\nGo to ${link} now.\n\n${items(21)}`;
}

describe("page links", () => {
  test("open a link, scroll, escape: each reader is back at its scroll and stop, three deep", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "A first", body: farLink("[[B second]]") },
        { name: "B second", body: farLink("[[C third]]") },
        { name: "C third", body: farLink("[[D fourth]]") },
        { name: "D fourth", body: farLink("[[A first]]") },
      ],
    });
    const { app, setup, tab, arrow, enter, pressEscape } = await mountDocs(mount, loaded, {
      height: 16,
    });
    const names = ["A first", "B second", "C third", "D fourth"];
    const seen: string[] = [];
    await tab();
    for (const depth of [0, 1, 2]) {
      // A doc screen takes focus with no stop; the side reader takes it from the tree's tab.
      if (depth > 0) await tab();
      for (let n = 0; n < 16; n++) await arrow("down");
      await tab();
      expect(cellOf(setup, `${names[depth + 1]} now`)?.bg).toBe(HACOPA.colours.selection);
      seen.push(setup.captureCharFrame());
      await enter();
      const top = app.getState().screens.at(-1);
      expect(top).toEqual(expect.objectContaining({ kind: "doc" }));
      expect(top?.pageId).toBe(pageNamed(app, names[depth + 1] ?? "").id);
      await until(setup, () => setup.captureCharFrame().includes("Item 1 "));
    }
    // The fourth page scrolls too, then each escape shows the reader below as it was left.
    for (let n = 0; n < 5; n++) await arrow("down");
    expect(screenKinds(loaded)).toEqual(["docs", "doc", "doc", "doc"]);
    for (const [depth, frame] of [...seen.entries()].reverse()) {
      await pressEscape();
      expect(setup.captureCharFrame()).toBe(frame);
      expect(cellOf(setup, `${names[depth + 1]} now`)?.bg).toBe(HACOPA.colours.selection);
    }
    expect(screenKinds(loaded)).toEqual(["docs"]);
  });

  test("[[setup]] opens the page Setup, by enter and by a click, and e edits it", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Guide", body: "Read [[setup]] first." },
        { name: "Setup", body: "# Setup steps" },
      ],
    });
    const { app, setup, tab, enter, press, pressEscape } = await mountDocs(mount, loaded);
    const target = pageNamed(app, "Setup").id;
    expect(cellOf(setup, "setup first")?.fg).toBe(HACOPA.colours.accent);
    await tab();
    await enter();
    expect(app.getState().screens.at(-1)).toEqual(
      expect.objectContaining({ kind: "doc", pageId: target }),
    );
    await until(setup, () => setup.captureCharFrame().includes("Setup steps"));
    await press("e");
    expect(app.getState().screens.at(-1)).toEqual(
      expect.objectContaining({ kind: "doc-editor", pageId: target }),
    );
    await pressEscape();
    await pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs"]);
    await clickIn(setup, "Read setup first.", "setup");
    expect(app.getState().screens.at(-1)).toEqual(
      expect.objectContaining({ kind: "doc", pageId: target }),
    );
  });

  test("a link names a page in a folder by its path: [[guides/install]] opens it, [[Install]] is no link to it", async () => {
    const loaded = await docsProject({
      folders: ["guides"],
      pages: [
        { name: "Guide", body: "Read [[Install]] or [[guides/install|the steps]] first." },
        { name: "Install", folder: "guides", body: "# Install steps" },
      ],
    });
    const { app, setup, tab, enter, arrow, pressEscape } = await mountDocs(mount, loaded);
    const target = pageNamed(app, "Install").id;
    await arrow("down");
    await until(setup, () => setup.captureCharFrame().includes("Install or"));
    expect(cellOf(setup, "Install or")?.fg).toBe(HACOPA.colours.error);
    expect(cellOf(setup, "the steps")?.fg).toBe(HACOPA.colours.accent);
    await tab();
    await enter();
    expect(app.getState().notice).toBe('no page "Install"');
    expect(screenKinds(loaded)).toEqual(["docs"]);
    await tab();
    await enter();
    expect(app.getState().screens.at(-1)).toEqual(
      expect.objectContaining({ kind: "doc", pageId: target }),
    );
    await until(setup, () => setup.captureCharFrame().includes("Install steps"));
    await pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs"]);
  });

  test("a link in a task item opens on a click; a click elsewhere on the item ticks it", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Guide", body: "- [ ] Follow [[Setup]] now" }, { name: "Setup" }],
    });
    const { app, setup, pressEscape } = await mountDocs(mount, loaded);
    const guide = pageNamed(app, "Guide").id;
    await clickIn(setup, "□ Follow Setup now", "Setup now");
    expect(screenKinds(loaded)).toEqual(["docs", "doc"]);
    await pressEscape();
    expect(app.getState().project?.bodies.get(guide)?.body).toBe("- [ ] Follow [[Setup]] now");
    await clickIn(setup, "□ Follow Setup now", "now");
    await until(
      setup,
      () => app.getState().project?.bodies.get(guide)?.body === "- [x] Follow [[Setup]] now",
    );
    expect(screenKinds(loaded)).toEqual(["docs"]);
  });

  test("a link inside a closed expander is no focus stop until the expander opens", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Guide", body: "::: details More\nInside [[Setup]]\n:::\n\nAfter [[setup]]" },
        { name: "Setup" },
      ],
    });
    const { setup, tab, enter, press } = await mountDocs(mount, loaded);
    const selection = HACOPA.colours.selection;
    expect(setup.captureCharFrame()).not.toContain("Inside");
    await tab();
    expect(cellOf(setup, "▸ More")?.bg).toBe(selection);
    await tab();
    expect(cellOf(setup, "setup")?.bg).toBe(selection);
    await press("TAB", { shift: true });
    expect(cellOf(setup, "▸ More")?.bg).toBe(selection);
    await enter();
    const frame = await tab();
    const row = rowOf(frame, "Inside Setup");
    const column = columnOf(lines(frame)[row] ?? "", "Inside Setup") + "Inside ".length;
    expect(cellColours(setup.captureSpans(), row)[column]?.bg).toBe(selection);
  });

  test("a doc screen whose page another process deletes closes on refresh; its links then point nowhere", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Guide", body: "Read [[Setup]] first." },
        { name: "Setup", body: "Steps" },
      ],
    });
    const { app, setup, tab, enter, refresh } = await mountDocs(mount, loaded);
    await tab();
    await enter();
    expect(screenKinds(loaded)).toEqual(["docs", "doc"]);
    await cliJson(loaded, ["page", "delete", await idArg(loaded, "page", "Setup")]);
    const frame = await refresh();
    expect(screenKinds(loaded)).toEqual(["docs"]);
    expect(app.getState().notice).toBe('page "Setup" was deleted');
    expect(frame).toContain('page "Setup" was deleted');
    expect(cellOf(setup, "Setup first")?.fg).toBe(HACOPA.colours.error);
    // The stop still has focus; enter says the page is gone.
    await enter();
    expect(app.getState().notice).toBe('no page "Setup"');
    expect(screenKinds(loaded)).toEqual(["docs"]);
  });

  test("a rename that two other pages link to says so, and those links draw in error", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "A one", body: "See [[Target]]." },
        { name: "B two", body: "Also [[target|the target]], not `[[Target]]`." },
        { name: "Target", body: "No links here." },
      ],
    });
    const { app, setup, press, type, enter, arrow } = await mountDocs(mount, loaded);
    await arrow("down");
    await arrow("down");
    await press("r");
    for (let n = 0; n < "Target".length; n++) await press("BACKSPACE");
    await type("Goal");
    await enter();
    await until(setup, () => app.getState().notice !== null);
    expect(app.getState().notice).toBe("page renamed; 2 links point nowhere");
    await arrow("up");
    expect(cellOf(setup, "the target")?.fg).toBe(HACOPA.colours.error);
    await arrow("up");
    expect(cellOf(setup, "Target.")?.fg).toBe(HACOPA.colours.error);
  });
});

describe("ticket links", () => {
  async function ticketDocs(spec: DocsSpec) {
    return loadedApp(0, async (handle) => {
      await createTicket(handle, { title: "Fix the login" });
      await createDocs(handle, spec);
    });
  }

  test("a ticket link shows the ticket's new title after an update elsewhere and a refresh, and opens its detail", async () => {
    const loaded = await ticketDocs({
      pages: [{ name: "Plan", body: "Work on [[#1]] and [[#7]] today." }],
    });
    const { app, setup, tab, enter, refresh, pressEscape } = await mountDocs(mount, loaded);
    expect(setup.captureCharFrame()).toContain("Work on #1 Fix the login and #7 unknown ticket");
    const ticket = app.getState().project?.tickets[0];
    if (ticket === undefined) throw new Error("no ticket");
    const colour = HACOPA.colours[STATUS_TOKENS[ticket.category]];
    expect(cellOf(setup, "Fix the login")?.fg).toBe(colour);
    expect(cellOf(setup, "#7 unknown ticket")?.fg).toBe(HACOPA.colours.error);
    await cliJson(loaded, ["ticket", "update", "1", "--title", "Login works"]);
    const frame = await refresh();
    expect(frame).toContain("Work on #1 Login works and #7 unknown ticket");
    await tab();
    await enter();
    expect(app.getState().screens.at(-1)).toEqual(
      expect.objectContaining({ kind: "ticket", ticketId: 1 }),
    );
    await pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs"]);
    expect(cellOf(setup, "#1 Login")?.bg).toBe(HACOPA.colours.selection);
    await tab();
    await enter();
    expect(app.getState().notice).toBe("no ticket #7");
    expect(screenKinds(loaded)).toEqual(["docs"]);
    // Over a doc screen too: the detail opens, and escape comes back to the stop.
    await step(setup, () => app.actions.pushDoc(pageNamed(app, "Plan").id));
    await until(setup, () => setup.captureCharFrame().includes("Login works"));
    await tab();
    await enter();
    expect(screenKinds(loaded)).toEqual(["docs", "doc", "ticket"]);
    await pressEscape();
    expect(screenKinds(loaded)).toEqual(["docs", "doc"]);
    expect(cellOf(setup, "#1 Login")?.bg).toBe(HACOPA.colours.selection);
  });
});
