// The CLI bench's baseline for `hacopa page check <name> --json`: reads the page with plain SQL,
// parses and checks it with `core`, and prints the same JSON bytes.
// Usage: bun scripts/bench-cli/check-page.ts <project.db> <pageName>
import { Database } from "bun:sqlite";
import { mermaidFences } from "../../src/core/markdown/diagram/fences.ts";
import { checkPage, pageCheckProject, pageReferences } from "../../src/core/markdown/page-check.ts";
import { parsePage } from "../../src/core/markdown/segments.ts";
import { sameName } from "../../src/core/names.ts";

const dbPath = process.argv[2];
const pageName = process.argv[3];
if (dbPath === undefined || pageName === undefined) {
  throw new Error("usage: bun scripts/bench-cli/check-page.ts <project.db> <pageName>");
}

const db = new Database(dbPath, { readwrite: true, strict: true });
const rows = db
  .query<{ name: string; folder_id: number | null; body: string | null }, []>(
    "SELECT name, folder_id, body FROM page",
  )
  .all();
const row = rows.find((each) => sameName(each.name, pageName));
if (row === undefined) {
  db.close();
  throw new Error(`page "${pageName}" not found`);
}

const raw = row.body ?? "";
const parsed = parsePage(raw, { inlines: "wiki-links" });
const refs = pageReferences(parsed, raw.includes("[["));
const statuses = refs.hasStatus
  ? db.query<{ name: string }, []>("SELECT name FROM status").all()
  : undefined;
const milestones = refs.hasMilestone
  ? db.query<{ name: string }, []>("SELECT name FROM milestone").all()
  : undefined;
const plans = refs.hasPlan
  ? db.query<{ name: string }, []>("SELECT name FROM plan").all()
  : undefined;
let pages: string[] | undefined;
if (refs.hasPageLink) {
  const folders = new Map(
    db
      .query<{ id: number; parent_id: number | null; name: string }, []>(
        "SELECT id, parent_id, name FROM folder",
      )
      .all()
      .map((folder) => [folder.id, folder]),
  );
  const pathOf = (id: number | null, name: string): string => {
    const folder = id === null ? undefined : folders.get(id);
    return folder === undefined ? name : pathOf(folder.parent_id, `${folder.name}/${name}`);
  };
  pages = rows.map((each) => pathOf(each.folder_id, each.name));
}
let tickets: number[] | undefined;
if (refs.ticketIds.size > 0) {
  tickets = [];
  const findTicket = db.query<{ id: number }, [number]>("SELECT id FROM ticket WHERE id = ?");
  for (const id of refs.ticketIds) {
    if (findTicket.get(id) !== null) tickets.push(id);
  }
}
db.close();

const index = pageCheckProject({
  ...(statuses === undefined ? {} : { statuses }),
  ...(milestones === undefined ? {} : { milestones }),
  ...(plans === undefined ? {} : { plans }),
  ...(pages === undefined ? {} : { pages }),
  ...(tickets === undefined ? {} : { tickets }),
});
const checkDiagram =
  mermaidFences(parsed).length > 0
    ? (await import("../../src/core/markdown/diagram/check.ts")).checkDiagram
    : null;
const problems = checkPage(parsed, index, checkDiagram).map((problem) => ({
  page: row.name,
  line: problem.line,
  rule: problem.rule,
  message: problem.message,
}));

const first = problems[0];
if (first !== undefined) {
  const count = problems.length === 1 ? "1 problem" : `${problems.length} problems`;
  const message = `${count}, first at ${first.page}:${first.line} (${first.rule}): ${first.message}`;
  process.stderr.write(
    `${JSON.stringify({
      error: {
        code: "validation",
        message,
        details: { rule: "page-problems", problems },
      },
    })}\n`,
  );
  process.exitCode = 1;
} else {
  process.stdout.write(`${JSON.stringify({ pages: 1, problems: [] })}\n`);
}
