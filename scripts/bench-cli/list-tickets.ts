// The CLI bench's baseline for `hacopa ticket list --json`: the same bytes from plain SQL.
// Usage: bun scripts/bench-cli/list-tickets.ts <project.db>
import { Database } from "bun:sqlite";

interface TicketRow {
  id: number;
  title: string;
  description: string | null;
  status: string;
  category: string;
  assignee: string | null;
  milestone: string | null;
  created: number;
  updated: number;
  etag: string;
}

const path = process.argv[2];
if (path === undefined)
  throw new Error("usage: bun scripts/bench-cli/list-tickets.ts <project.db>");
const db = new Database(path, { readwrite: true, strict: true });

const tags = new Map<number, string[]>();
const tagRows = db
  .query<{ ticket_id: number; name: string }, []>(
    "SELECT tt.ticket_id, g.name FROM ticket_tag tt JOIN tag g ON g.id = tt.tag_id",
  )
  .all();
for (const row of tagRows) {
  const list = tags.get(row.ticket_id);
  if (list === undefined) tags.set(row.ticket_id, [row.name]);
  else list.push(row.name);
}
for (const list of tags.values()) {
  list.sort((a, b) => {
    const x = a.toLowerCase();
    const y = b.toLowerCase();
    return x < y ? -1 : x > y ? 1 : 0;
  });
}

const dependsOn = new Map<number, number[]>();
const dependencyRows = db
  .query<{ ticket_id: number; depends_on_id: number }, []>(
    "SELECT ticket_id, depends_on_id FROM ticket_dependency ORDER BY ticket_id, depends_on_id",
  )
  .all();
for (const row of dependencyRows) {
  const list = dependsOn.get(row.ticket_id);
  if (list === undefined) dependsOn.set(row.ticket_id, [row.depends_on_id]);
  else list.push(row.depends_on_id);
}

const tickets = db
  .query<TicketRow, []>(
    `SELECT t.id, t.title, t.description, s.name AS status, s.category, t.assignee,
     m.name AS milestone, t.created, t.updated, t.etag FROM ticket t
     JOIN status s ON s.id = t.status_id LEFT JOIN milestone m ON m.id = t.milestone_id
     ORDER BY t.rank`,
  )
  .all()
  .map((row) => ({
    id: row.id,
    title: row.title,
    description: row.description,
    status: row.status,
    category: row.category,
    tags: tags.get(row.id) ?? [],
    assignee: row.assignee,
    milestone: row.milestone,
    dependsOn: dependsOn.get(row.id) ?? [],
    created: new Date(row.created).toISOString(),
    updated: new Date(row.updated).toISOString(),
    etag: row.etag,
  }));
db.close();
process.stdout.write(`${JSON.stringify(tickets)}\n`);
