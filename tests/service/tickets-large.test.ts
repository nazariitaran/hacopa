import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import { homedir } from "node:os";
import { join } from "node:path";
import { openProject, resolveProject } from "../../src/service/projects.ts";
import { listTickets } from "../../src/service/tickets.ts";
import { buildTicketFixture, FIXTURE_TAGS } from "../fixtures/tickets.ts";
import { freshHome } from "../workspace.ts";

test("a project with 4,000 tickets lists them all in rank order", async () => {
  const fixture = await buildTicketFixture({ home: freshHome() });
  const found = resolveProject({ cwd: "/", env: fixture.env, project: "bench" });
  const project = await openProject(found, fixture.env);
  try {
    const tickets = await listTickets(project);
    expect(tickets.length).toBe(4000);
    expect(tickets.map((t) => t.id)).toEqual([...fixture.rankOrder]);
    expect(fixture.rankOrder.slice(0, 10)).not.toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    expect(new Set(tickets.map((t) => t.status)).size).toBe(4);
    expect(new Set(tickets.flatMap((t) => t.tags))).toEqual(new Set(FIXTURE_TAGS));
    expect(tickets.some((t) => t.description === null)).toBe(true);
    expect(tickets.some((t) => t.assignee === null)).toBe(true);

    const tagged = await listTickets(project, { tag: "cli", category: "complete" });
    const order = new Map(fixture.rankOrder.map((id, n) => [id, n]));
    const positions = tagged.map((t) => order.get(t.id) ?? -1);
    expect(tagged.length).toBeGreaterThan(0);
    expect(positions).toEqual([...positions].sort((a, b) => a - b));
    for (const ticket of tagged) {
      expect(ticket.tags).toContain("cli");
      expect(ticket.category).toBe("complete");
    }
  } finally {
    await project.close();
  }
}, 30_000);

test("a small fixture keeps only the tags its tickets use", async () => {
  const fixture = await buildTicketFixture({ home: freshHome(), tickets: 2 });
  const db = new Database(fixture.databasePath, { readonly: true });
  try {
    expect(db.query("SELECT name FROM tag ORDER BY name").all()).toEqual([
      { name: "docs" },
      { name: "tui" },
    ]);
  } finally {
    db.close();
  }
});

test("the fixture refuses the real data folder and any folder inside it", async () => {
  const real = join(homedir(), ".hacopa");
  for (const home of [real, join(real, "projects"), `${real}/`]) {
    await expect(buildTicketFixture({ home })).rejects.toThrow("real data folder");
  }
});
