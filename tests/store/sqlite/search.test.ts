import { Database } from "bun:sqlite";
import { expect, test } from "bun:test";
import type { SearchRow } from "../../../src/core/search-rows.ts";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { createProjectDatabase } from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject } from "../contract/helpers.ts";

const NOW = Date.UTC(2026, 11, 10, 9, 30);

test("the rows come from one moment: a write by another connection mid-visit is not seen", async () => {
  const project = newProject();
  const store = await createProjectDatabase(project);
  const other = new Database(projectDatabasePath(project.id));
  try {
    await store.createTicket({ title: "Alpha" }, NOW);
    await store.addTicketComment(1, "Before", null, NOW);
    const seen: SearchRow[] = [];
    await store.visitSearchRows({}, (row) => {
      if (seen.length === 0) {
        other.run(
          "INSERT INTO ticket_comment (ticket_id, author, body, created) VALUES (1, NULL, 'During', ?)",
          [NOW],
        );
      }
      seen.push(row);
    });
    expect(seen.map((row) => row.body)).toEqual([null, "Before"]);
    expect((await store.listTicketComments(1)).map((c) => c.body)).toEqual(["Before", "During"]);
  } finally {
    other.close();
    await store.close();
  }
});
