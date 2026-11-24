import { afterEach, describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/ticket.ts";
import { createPage } from "../../../src/service/pages.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import { mountPerTest } from "../render.ts";
import { closeHandles, loadedApp } from "../state/helpers.ts";
import { cliJson, runElsewhere, until } from "../tickets/helpers.tsx";
import { mountDocs, pageNamed } from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

async function projectWithTicketsAndPages(pages: readonly { name: string; body: string }[]) {
  return loadedApp(0, async (handle) => {
    await createTicket(handle, {
      title: "Alpha task",
      status: "To do",
      tags: ["docs", "tui"],
      assignee: "Ada",
    });
    await createTicket(handle, {
      title: "Beta task",
      status: "Done",
      tags: ["cli"],
      assignee: "Grace",
    });
    await createTicket(handle, {
      title: "Gamma task",
      status: "To do",
      tags: ["docs"],
      assignee: "Ada",
    });
    await createTicket(handle, {
      title: "Delta task",
      status: "In progress",
      tags: ["tui"],
      assignee: "Grace",
    });
    await createTicket(handle, {
      title: "Epsilon task",
      status: "Backlog",
      tags: ["docs"],
      assignee: null,
    });
    for (const page of pages) {
      await createPage(handle, { name: page.name, folder: "", body: page.body });
    }
  });
}

/** Ticket ids shown in `#<id>` order in the reader pane. */
function listedIds(frame: string): number[] {
  return [...frame.matchAll(/#(\d+)\s+\w+ task/g)].map((match) => Number(match[1]));
}

describe("ticket blocks in the Docs reader", () => {
  test("ticket-list matches hacopa ticket list --json for status, category, tag and assignee", async () => {
    const cases: readonly [string, string, string[]][] = [
      ["By status", '::ticket-list status="To do"', ["ticket", "list", "--status", "To do"]],
      [
        "By category",
        "::ticket-list category=started",
        ["ticket", "list", "--category", "started"],
      ],
      ["By tag", "::ticket-list tag=docs", ["ticket", "list", "--tag", "docs"]],
      ["By assignee", "::ticket-list assignee=Ada", ["ticket", "list", "--assignee", "Ada"]],
    ];
    const loaded = await projectWithTicketsAndPages(cases.map(([name, body]) => ({ name, body })));
    const { app } = loaded;
    const docs = await mountDocs(mount, loaded, { width: 110, height: 30 });
    for (const [name, , cliArgs] of cases) {
      const page = pageNamed(app, name);
      app.actions.selectDoc({ kind: "page", id: page.id });
      await until(docs.setup, () => app.getState().project?.bodies.has(page.id) === true);
      const frame = await until(docs.setup, () => docs.setup.captureCharFrame().includes(name));
      const cli = (await cliJson(loaded, cliArgs)) as TicketRecord[];
      expect(listedIds(frame)).toEqual(cli.map((ticket) => ticket.id));
    }
  });

  test("ticket-table sorted by status uses status order then rank order, and shift+o reverses it", async () => {
    const loaded = await projectWithTicketsAndPages([
      { name: "Table", body: "::ticket-table columns=id,title,status sort=status" },
    ]);
    const { app } = loaded;
    const docs = await mountDocs(mount, loaded, { width: 110, height: 30 });
    const page = pageNamed(app, "Table");
    await until(docs.setup, () => app.getState().project?.bodies.has(page.id) === true);

    const rowOrder = (frame: string) =>
      [...frame.matchAll(/(Alpha|Beta|Gamma|Delta|Epsilon) task/g)].map((match) => match[1]);

    // Status order: Backlog (Epsilon), To do (Alpha, Gamma in rank order), In progress (Delta), Done (Beta).
    const initial = await until(docs.setup, () =>
      docs.setup.captureCharFrame().includes("Epsilon task"),
    );
    expect(rowOrder(initial)).toEqual(["Epsilon", "Alpha", "Gamma", "Delta", "Beta"]);

    // Focus the reader's first row stop and reverse with shift+o.
    await docs.tab();
    const reversed = await docs.press("O", { shift: true });
    expect(rowOrder(reversed)).toEqual(["Beta", "Delta", "Alpha", "Gamma", "Epsilon"]);

    // Pressing o cycles to the next column (back to rank order since status is the last shown column).
    const rankOrder = await docs.press("o");
    expect(rowOrder(rankOrder)).toEqual(["Alpha", "Beta", "Gamma", "Delta", "Epsilon"]);

    // Enter on a table row opens that ticket's detail, and escape returns to the page.
    await docs.enter();
    expect(app.getState().screens.at(-1)).toMatchObject({ kind: "ticket", ticketId: 1 });
    await docs.pressEscape();
    expect(app.getState().screens.at(-1)?.kind).toBe("docs");
  });

  test("consecutive o and shift+o on a limited table keep focus even when the focused ticket is evicted", async () => {
    const loaded = await projectWithTicketsAndPages([
      { name: "Limited", body: "::ticket-table columns=id,title,status limit=2" },
    ]);
    const { app } = loaded;
    const docs = await mountDocs(mount, loaded, { width: 110, height: 30 });
    const page = pageNamed(app, "Limited");
    await until(docs.setup, () => app.getState().project?.bodies.has(page.id) === true);

    const rowOrder = (frame: string) =>
      [...frame.matchAll(/(Alpha|Beta|Gamma|Delta|Epsilon) task/g)].map((match) => match[1]);

    // Rank order with limit=2: Alpha (#1), Beta (#2).
    const initial = await until(docs.setup, () =>
      docs.setup.captureCharFrame().includes("Alpha task"),
    );
    expect(rowOrder(initial)).toEqual(["Alpha", "Beta"]);

    // Focus the 1st row (Alpha), sort by id (still Alpha, Beta), then reverse (Epsilon, Delta — Alpha evicted!).
    await docs.tab();
    await docs.press("o");
    const reversed = await docs.press("O", { shift: true });
    expect(rowOrder(reversed)).toEqual(["Epsilon", "Delta"]);

    // Focus stayed on row 0, so another shift+o reverses back to Alpha, Beta and o advances to title sort.
    const back = await docs.press("O", { shift: true });
    expect(rowOrder(back)).toEqual(["Alpha", "Beta"]);
    const byTitle = await docs.press("o");
    expect(rowOrder(byTitle)).toEqual(["Alpha", "Beta"]);
  });

  test("enter on a row opens the ticket detail and escape returns to the same scroll and stop", async () => {
    const filler = Array.from({ length: 24 }, (_, n) => `Intro line ${n + 1}.`).join("\n\n");
    const loaded = await projectWithTicketsAndPages([
      { name: "Scrollable", body: `${filler}\n\n::ticket-list` },
    ]);
    const { app } = loaded;
    const docs = await mountDocs(mount, loaded, { width: 110, height: 24 });
    const page = pageNamed(app, "Scrollable");
    await until(docs.setup, () => app.getState().project?.bodies.has(page.id) === true);

    // Move focus to the reader, scroll to the bottom where the ticket list lives, and focus the 3rd row.
    await docs.tab();
    for (let i = 0; i < 40; i++) await docs.arrow("down");
    await until(docs.setup, () => docs.setup.captureCharFrame().includes("#3 Gamma task"));
    await docs.tab();
    await docs.tab();
    await docs.tab();
    const before = docs.setup.captureCharFrame();

    // Enter opens ticket #3's detail.
    await docs.enter();
    expect(app.getState().screens.at(-1)).toMatchObject({ kind: "ticket", ticketId: 3 });
    expect(docs.setup.captureCharFrame()).toContain("Gamma task");

    // Escape comes back to the page at the exact same scroll and focused stop.
    await docs.pressEscape();
    expect(app.getState().screens.at(-1)?.kind).toBe("docs");
    expect(docs.setup.captureCharFrame()).toBe(before);
  });

  test("another process moving a ticket to Done updates ::progress after a refresh", async () => {
    const loaded = await projectWithTicketsAndPages([{ name: "Status", body: "::progress" }]);
    const { app } = loaded;
    const docs = await mountDocs(mount, loaded, { width: 100, height: 24 });
    const page = pageNamed(app, "Status");
    await until(docs.setup, () => app.getState().project?.bodies.has(page.id) === true);
    expect(docs.setup.captureCharFrame()).toContain("1 of 5 done");

    // Another process moves ticket #1 to Done.
    await runElsewhere(loaded, ["ticket", "update", "1", "--status", "Done"]);
    const after = await docs.refresh();
    expect(after).toContain("2 of 5 done");
  });
});
