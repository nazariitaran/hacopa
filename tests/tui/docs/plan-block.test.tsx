import { afterEach, describe, expect, test } from "bun:test";
import type { NewTicket } from "../../../src/core/ticket.ts";
import { createPage } from "../../../src/service/pages.ts";
import { createPlan } from "../../../src/service/plans.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles, type LoadedApp, loadedApp } from "../state/helpers.ts";
import { mountTickets, runElsewhere, until } from "../tickets/helpers.tsx";
import { lines, lineWith } from "../widgets/helpers.tsx";
import { mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Root, then Upper and Lower on it, then Next on Upper. */
const DIAMOND: readonly NewTicket[] = [
  { title: "Root", status: "Done" },
  { title: "Upper", status: "In progress", dependsOn: [1] },
  { title: "Lower", status: "To do", dependsOn: [1] },
  { title: "Next", status: "To do", dependsOn: [2] },
];

/** 14 tickets, each waiting for the one before: 14 steps, wider than any reader here. */
const CHAIN: readonly NewTicket[] = Array.from({ length: 14 }, (_, i) => ({
  title: `Link ${i + 1}`,
  status: "To do",
  ...(i === 0 ? {} : { dependsOn: [i] }),
}));

/** The plan `Launch` over the tickets, which all join it, and the pages. */
function planProject(
  tickets: readonly NewTicket[],
  pages: readonly { name: string; body: string }[],
  descriptions: readonly NewTicket[] = [],
): Promise<LoadedApp> {
  return loadedApp(0, async (handle) => {
    const ids: number[] = [];
    for (const ticket of tickets) ids.push((await createTicket(handle, ticket)).id);
    await createPlan(handle, { name: "Launch", include: { tickets: ids } });
    for (const ticket of descriptions) await createTicket(handle, ticket);
    for (const page of pages)
      await createPage(handle, { name: page.name, folder: "", body: page.body });
  });
}

async function docsOn(loaded: LoadedApp, name: string, size = { width: 122, height: 30 }) {
  const docs = await mountDocs(mount, loaded, size);
  const { app } = loaded;
  const page = pageNamed(app, name);
  app.actions.selectDoc({ kind: "page", id: page.id });
  await until(docs.setup, () => app.getState().project?.bodies.has(page.id) === true);
  const frame = await until(docs.setup, () => docs.setup.captureCharFrame().includes(name));
  return { ...docs, frame };
}

const topScreen = (loaded: LoadedApp) => loaded.app.getState().screens.at(-1);

describe("the plan block in a page", () => {
  test("draws the plan at the reader's width, at the densest density that fits", async () => {
    const loaded = await planProject(DIAMOND, [{ name: "Roadmap", body: "::plan name=launch" }]);
    // Wide enough for the normal cards: each has its title, then its mark, id and readiness.
    const wide = await docsOn(loaded, "Roadmap", { width: 160, height: 30 });
    expect(lineWith(wide.frame, "▌ Root")).toContain("▶▌ Upper");
    expect(lineWith(wide.frame, "▌ ● #1 · done")).toContain("▌ ◐ #2 · in-progress");
    expect(lineWith(wide.frame, "▶▌ Lower")).toBeDefined();
    expect(lineWith(wide.frame, "Launch")).toBeDefined();
    expect(wide.frame).not.toContain("cut at right");
    // Untraced: the edges are light.
    expect(lines(wide.frame).slice(2).join("\n")).not.toContain("━");
  });

  test("a reader too narrow for the normal cards draws the compact ones", async () => {
    const loaded = await planProject(DIAMOND, [{ name: "Roadmap", body: "::plan name=Launch" }]);
    const { frame } = await docsOn(loaded, "Roadmap", { width: 122, height: 30 });
    expect(lineWith(frame, "▌ ● #1 Root")).toContain("▶▌ ◐ #2 Upper");
    expect(lineWith(frame, "▌ ▷ #3 Lower")).toBeDefined();
    expect(frame).not.toContain("· done");
    expect(frame).not.toContain("cut at right");
  });

  test("a plan wider than the reader is cut at its right edge with a line saying so", async () => {
    const loaded = await planProject(CHAIN, [{ name: "Chain", body: "::plan name=Launch" }]);
    const { frame } = await docsOn(loaded, "Chain", { width: 80, height: 30 });
    // The smallest density, cut: the first links show, the last does not.
    expect(frame).toContain("▌#1");
    expect(frame).not.toContain("#14");
    expect(lineWith(frame, "cut at right:")).toContain("columns wide");
    expect(lineWith(frame, "cut at right:")).not.toContain("…");
  });

  test("a narrow reader takes a less dense density, and draws nothing past its edge", async () => {
    const loaded = await planProject(DIAMOND, [{ name: "Roadmap", body: "::plan name=Launch" }]);
    const docs = await mountDocs(mount, loaded, { width: 60, height: 24, page: "none" });
    const page = pageNamed(loaded.app, "Roadmap");
    await step(docs.setup, () => loaded.app.actions.pushDoc(page.id));
    const frame = await until(docs.setup, () => docs.setup.captureCharFrame().includes("▌"));
    // Too narrow for two-line cards: the compact cards fit on one line each, or the mini ones.
    expect(frame).not.toContain("· done");
    expect(frame).toContain("#4");
    for (const line of lines(frame)) expect(Bun.stringWidth(line)).toBeLessThanOrEqual(60);
  });

  test("is a focus stop: enter opens the plan view, and escape comes back to the page as it was left", async () => {
    const intro = Array.from({ length: 30 }, (_, i) => `Intro line ${i + 1}`).join("\n\n");
    const loaded = await planProject(DIAMOND, [
      { name: "Roadmap", body: `${intro}\n\n::plan name=Launch\n\nAfter the plan.` },
    ]);
    const docs = await docsOn(loaded, "Roadmap", { width: 122, height: 24 });
    const { app } = loaded;
    // Into the reader, then scroll the plan into sight and walk to its stop.
    await docs.tab();
    let shown = docs.setup.captureCharFrame();
    for (let i = 0; i < 80 && !shown.includes("Lower"); i++) shown = await docs.arrow("down");
    const left = await docs.tab();
    expect(lineWith(left, "#1 Root")).toBeDefined();

    await docs.enter();
    const plan = app.getState().project?.plans[0];
    expect(topScreen(loaded)).toMatchObject({ kind: "plan", planId: plan?.id });
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs", "plan"]);

    // The view opens traced: the first escape clears the trace, the second closes the view.
    await docs.pressEscape();
    expect(topScreen(loaded)?.kind).toBe("plan");
    const back = await docs.pressEscape();
    expect(topScreen(loaded)?.kind).toBe("docs");
    expect(back).toBe(left);
    // Focus is still on the block: enter opens the plan again.
    await docs.enter();
    expect(topScreen(loaded)?.kind).toBe("plan");
  });

  test("a click on the plan's name opens the plan view", async () => {
    const loaded = await planProject(DIAMOND, [
      { name: "Roadmap", body: "Intro\n\n::plan name=Launch" },
    ]);
    const docs = await docsOn(loaded, "Roadmap");
    const row = lines(docs.frame).findIndex((line) => / Launch +$/.test(line.replace(/│/g, "")));
    expect(row).toBeGreaterThan(0);
    await docs.click("Launch", row);
    expect(topScreen(loaded)?.kind).toBe("plan");
  });

  test("an unknown plan and a missing name draw problem lines, counted above the page", async () => {
    const loaded = await planProject(DIAMOND, [
      { name: "Broken", body: "::plan name=Ghost\n\n::plan Launch" },
    ]);
    const { frame, tab, enter } = await docsOn(loaded, "Broken");
    expect(lineWith(frame, "┌─Broken")).toBeDefined();
    expect(frame).toContain("▲ 2 problems");
    expect(frame).toContain("line 1:");
    expect(frame).toContain("line 3:");
    expect(frame).toContain('▲ plan "Ghost" does not exist');
    expect(frame).toContain('▲ "plan" needs name=<plan>');
    // Neither is a stop.
    await tab();
    await enter();
    expect(topScreen(loaded)?.kind).toBe("docs");
  });

  test("a plan deleted elsewhere is an unknown plan after a refresh", async () => {
    const loaded = await planProject(DIAMOND, [{ name: "Roadmap", body: "::plan name=Launch" }]);
    const docs = await docsOn(loaded, "Roadmap");
    expect(docs.frame).toContain("#1 Root");
    await runElsewhere(loaded, ["plan", "delete", "Launch"]);
    const frame = await docs.refresh();
    const after = await until(docs.setup, () =>
      docs.setup.captureCharFrame().includes('plan "Launch" does not exist'),
    );
    expect(after).not.toContain("#1 Root");
    expect(frame).toBeDefined();
  });
});

describe("the plan block in a ticket description", () => {
  test("draws the plan, and enter pushes the plan view from the detail; escape comes back", async () => {
    const loaded = await planProject(
      DIAMOND,
      [],
      [
        {
          title: "Release notes",
          status: "To do",
          description: "See the plan.\n\n::plan name=Launch",
        },
      ],
    );
    // Wide enough for the description column to fit the cards with their titles.
    const mounted = await mountTickets(mount, loaded, { view: "table", height: 30, width: 180 });
    const { app } = loaded;
    await step(mounted.setup, () => app.actions.selectTicket(5));
    const detail = await mounted.enter();
    expect(topScreen(loaded)).toMatchObject({ kind: "ticket", ticketId: 5 });
    expect(lineWith(detail, "▌ Root")).toContain("▶▌ Upper");

    const focused = await step(mounted.setup, () => mounted.setup.mockInput.pressTab());
    await mounted.enter();
    const plan = app.getState().project?.plans[0];
    expect(topScreen(loaded)).toMatchObject({ kind: "plan", planId: plan?.id });

    await mounted.pressEscape();
    const back = await mounted.pressEscape();
    expect(topScreen(loaded)).toMatchObject({ kind: "ticket", ticketId: 5 });
    expect(back).toBe(focused);
  });
});
