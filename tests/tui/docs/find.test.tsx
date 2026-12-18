import { afterEach, describe, expect, test } from "bun:test";
import { ManualClock } from "@opentui/core/testing";
import { act } from "react";
import { createAnchor } from "../../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../../src/core/markdown/segments.ts";
import { createPageThread } from "../../../src/service/comments.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { mountApp } from "../commands/harness.tsx";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { mountTickets, ticketsProject } from "../tickets/helpers.tsx";
import { docsProject, mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

describe("in-document find on DocsPage and PageView", () => {
  test("ctrl+f from the Docs tree focuses the visible page and opens find immediately", async () => {
    const loaded = await docsProject({
      pages: [
        { name: "Guide", body: "Deploy guide: run deploy now." },
        { name: "Other", body: "Another page." },
      ],
    });
    const { setup, press, type, enter, pressEscape } = await mountDocs(mount, loaded, {
      width: 120,
      height: 24,
    });

    // Focus starts in the Docs tree; pressing ctrl+f opens find in the page beside it.
    await press("f", { ctrl: true });
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();

    await type("deploy");
    expect(setup.captureCharFrame()).toContain("1/2");

    await enter();
    expect(setup.captureCharFrame()).toContain("2/2");

    // Escape closes find and leaves focus on the reader.
    await pressEscape();
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(setup.captureCharFrame()).not.toContain("2/2");
  });

  test("ctrl+f does nothing from the Docs tree on a narrow screen or when a folder is selected", async () => {
    const loaded = await docsProject({
      folders: ["Guides"],
      pages: [{ name: "Setup", folder: "Guides", body: "Setup content." }],
    });
    // Wide screen: docs starts on the first page; move up to the folder "Guides".
    const wide = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await wide.arrow("up");
    await wide.press("f", { ctrl: true });
    expect(wide.setup.renderer.currentFocusedEditor).toBeNull();

    // Narrow screen: no reader is shown beside the tree.
    const narrow = await mountDocs(mount, loaded, { width: 60, height: 24 });
    await narrow.arrow("down");
    await narrow.press("f", { ctrl: true });
    expect(narrow.setup.renderer.currentFocusedEditor).toBeNull();
  });

  test("typing thread keys (r, x, [, ], backspace) in find does not trigger thread actions, and escape closes find before thread", async () => {
    const body = "Read [rx] notes carefully.";
    const loaded = await docsProject({ pages: [{ name: "Notes", body }] });
    const page = pageNamed(loaded.app, "Notes");
    const segs = segmentsOf(parsePage(body));
    const at = segs[0]?.text.indexOf("notes") ?? 0;
    const anchor = createAnchor(segs, 0, at, at + 5);
    if (anchor === undefined) throw new Error("missing anchor");
    await createPageThread(loaded.handle, page.id, [anchor], "A comment on notes.");
    await loaded.app.actions.refresh();

    const { setup, tab, press, type, pressEscape } = await mountDocs(mount, loaded, {
      width: 120,
      height: 24,
    });
    // Focus reader, open the active thread with `]`, then open find with ctrl+f.
    await tab();
    await press("]");
    expect(setup.captureCharFrame()).toContain("A comment on notes.");

    await press("f", { ctrl: true });
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();

    // Typing `[rx]` + backspace must land in the find input, NOT reply/resolve/delete the thread!
    await type("[rx]z");
    await press("BACKSPACE");
    const frame = setup.captureCharFrame();
    expect(frame).toContain("1/1");
    expect(frame).toContain("A comment on notes.");
    expect(frame).not.toContain("Delete thread");
    expect(frame).not.toContain("Reply");

    // First Escape closes find, leaving the thread panel still open.
    await pressEscape();
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    expect(setup.captureCharFrame()).not.toContain("1/1 │");
    expect(setup.captureCharFrame()).toContain("A comment on notes.");

    // Second Escape closes the active thread.
    await pressEscape();
    expect(setup.captureCharFrame()).not.toContain("A comment on notes.");
  });

  test("ctrl+f from the thread panel focuses the reader and opens find", async () => {
    const body = "Target word here.";
    const loaded = await docsProject({ pages: [{ name: "Spec", body }] });
    const page = pageNamed(loaded.app, "Spec");
    const segs = segmentsOf(parsePage(body));
    const anchor = createAnchor(segs, 0, 0, 6);
    if (anchor === undefined) throw new Error("missing anchor");
    await createPageThread(loaded.handle, page.id, [anchor], "Thread body.");
    await loaded.app.actions.refresh();

    const { setup, tab, press, type } = await mountDocs(mount, loaded, { width: 120, height: 24 });
    await tab();
    await press("]");
    // Switch focus from reader to the thread panel.
    await tab();
    expect(setup.captureCharFrame()).toContain("Thread body.");

    // Pressing ctrl+f from the thread panel opens find in the reader.
    await press("f", { ctrl: true });
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    await type("target");
    expect(setup.captureCharFrame()).toContain("1/1");
  });

  test("rebinding reader.find works from the Docs tree and still lets that key type in FindBar and Docs filter", async () => {
    const loaded = await docsProject({
      pages: [{ name: "Config", body: "Check key=value and key=other." }],
    });
    const clock = new ManualClock();
    act(() => loaded.app.actions.showPage("docs"));
    const { setup } = await mountApp(mount, {
      app: loaded.app,
      settings: { keyBindings: { "reader.find": ["g"] } },
      followLook: true,
      renderer: { clock, width: 120, height: 24 },
    });
    await step(setup);

    // Custom binding `g` from the Docs tree opens find in the visible page.
    await step(setup, () => setup.mockInput.pressKey("g"));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();

    // Typing `g` inside FindBar inserts `g` rather than re-triggering find.
    for (const ch of "g") await step(setup, () => setup.mockInput.pressKey(ch));
    expect(setup.captureCharFrame()).toContain("0/0");

    // Escape closes find; Escape again returns to tree; `/` filter also accepts `g` literally.
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));
    expect(setup.renderer.currentFocusedEditor).toBeNull();
    await step(setup, () => setup.mockInput.pressEscape());
    await step(setup, () => clock.advance(20));

    await step(setup, () => setup.mockInput.pressKey("/"));
    await step(setup, () => setup.mockInput.pressKey("g"));
    expect(setup.captureCharFrame()).toContain("Config");
  });

  test("ctrl+f works inside TicketDetail description and Plan DescriptionScreen overlay", async () => {
    const loaded = await ticketsProject([
      {
        title: "Ship auth",
        status: "To do",
        description: "Verify token refresh and token expiry.",
      },
    ]);
    await createPlan(loaded.handle, {
      name: "Launch",
      filter: "id = 1",
      description: "Launch checklist: confirm rollout and confirm alerts.",
    });
    await loaded.app.actions.refresh();

    const { setup } = await mountTickets(mount, loaded, { width: 100, height: 24 });
    // Open TicketDetail via Enter on the selected ticket.
    await step(setup, () => setup.mockInput.pressEnter());
    expect(setup.captureCharFrame()).toContain("Verify token refresh");

    await step(setup, () => setup.mockInput.pressKey("f", { ctrl: true }));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    for (const ch of "token") await step(setup, () => setup.mockInput.pressKey(ch));
    expect(setup.captureCharFrame()).toContain("1/2");

    // Switch to Plans, open Launch, press `d` for DescriptionScreen overlay, and search inside it.
    act(() => loaded.app.actions.showPage("plans"));
    await step(setup);
    await step(setup, () => setup.mockInput.pressEnter());
    await step(setup, () => setup.mockInput.pressKey("d"));
    // DescriptionScreen measures its available rows and fitRows height over two frames.
    await step(setup);
    await step(setup);
    expect(setup.captureCharFrame()).toContain("Launch checklist");

    await step(setup, () => setup.mockInput.pressKey("f", { ctrl: true }));
    expect(setup.renderer.currentFocusedEditor).not.toBeNull();
    for (const ch of "confirm") await step(setup, () => setup.mockInput.pressKey(ch));
    expect(setup.captureCharFrame()).toContain("1/2");
  });
});
