// What `hacopa search` costs as a project grows: the median time and the peak resident memory of
// fresh `hacopa search --json` processes at 1x, 10x and 100x a dumped project, beside a bare script
// that scans the same database in plain SQL and JavaScript. It reports; there is no budget.
// Usage: bun scripts/bench-search.ts <dump.json> [runs]
// Make the dump with `bun scripts/dev-reload.ts dump <file>`. Every project is built in a temporary
// data folder, deleted at the end.
import { Database } from "bun:sqlite";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { evenRanks } from "../src/core/rank.ts";
import { projectDatabasePath } from "../src/store/paths.ts";
import { median } from "../tests/tui/pty.ts";
import { type Dump, load, readDumpFile } from "./dev-reload.ts";

const REPO = join(import.meta.dir, "..");
const [dumpArgument, runsArgument = "15"] = process.argv.slice(2);
if (dumpArgument === undefined || !/^[1-9][0-9]*$/.test(runsArgument)) {
  console.error("usage: bun scripts/bench-search.ts <dump.json> [runs]");
  process.exit(2);
}
const RUNS = Number(runsArgument);
const SIZES = [1, 10, 100];
const QUERIES = [["linux"], ["ticket"], ["install", "script"]];
const MEMORY_RUNS = 3;

const home = mkdtempSync(join(tmpdir(), "hacopa-bench-search-"));
// Set before anything reads the data folder, so nothing here can reach the real one.
process.env.HACOPA_HOME = home;
const env: Record<string, string> = {};
for (const [key, value] of Object.entries(process.env)) {
  if (value !== undefined && key !== "DEV" && !key.startsWith("HACOPA_")) env[key] = value;
}
env.HACOPA_HOME = home;

const BARE = join(home, "bare-scan.ts");
writeFileSync(
  BARE,
  `import { Database } from "bun:sqlite";
const [path, ...words] = process.argv.slice(2);
const terms = words.map((word) => word.toLowerCase());
const db = new Database(path, { readonly: true });
const TABLES = [
  "SELECT title, description AS body FROM ticket",
  "SELECT name AS title, body FROM page",
  "SELECT NULL AS title, body FROM ticket_comment",
  "SELECT NULL AS title, body FROM page_comment",
];
let hits = 0;
for (const sql of TABLES) {
  for (const row of db.query(sql).iterate()) {
    const lines = [row.title ?? "", ...(row.body ?? "").split("\\n")];
    for (const line of lines) {
      const folded = line.toLowerCase();
      if (terms.some((term) => folded.includes(term))) hits += 1;
    }
  }
}
db.close();
console.log(JSON.stringify({ hits }));
`,
);
const EMPTY = join(home, "empty.ts");
writeFileSync(EMPTY, "");

/** The dump copied `times` times with new ids and names; each copy's titles carry a marker word. */
function scaled(source: Dump, times: number, name: string): Dump {
  const max = (ids: readonly number[]) => Math.max(0, ...ids);
  const ticketMax = max(source.tickets.map((t) => t.id));
  const folderMax = max(source.folders.map((f) => f.id));
  const pageMax = max(source.pages.map((p) => p.id));
  const threadMax = max(source.pageThreads.map((t) => t.id));
  const pageCommentMax = max(source.pageThreads.flatMap((t) => t.comments.map((c) => c.id)));
  const ticketCommentMax = max(source.ticketComments.map((c) => c.id));
  const byRank = [...source.tickets].sort((a, b) => (a.rank < b.rank ? -1 : 1));
  const ranks = evenRanks(byRank.length * times);
  const copies = Array.from({ length: times }, (_, copy) => copy);
  const marked = (text: string, copy: number) => (copy === 0 ? text : `${text} copy${copy}`);
  const sequences = Object.fromEntries(
    Object.entries(source.sequences).map(([key, value]) => [key, value * times]),
  ) as Dump["sequences"];
  return {
    ...source,
    project: { id: Bun.randomUUIDv7(), name },
    sequences,
    tickets: copies.flatMap((copy) =>
      byRank.map((ticket, index) => ({
        ...ticket,
        id: ticket.id + copy * ticketMax,
        title: marked(ticket.title, copy),
        rank: ranks[copy * byRank.length + index] ?? "",
        dependsOn: ticket.dependsOn.map((id) => id + copy * ticketMax),
      })),
    ),
    folders: copies.flatMap((copy) =>
      source.folders.map((folder) => ({
        ...folder,
        id: folder.id + copy * folderMax,
        parentId: folder.parentId === null ? null : folder.parentId + copy * folderMax,
        name: folder.parentId === null ? marked(folder.name, copy) : folder.name,
      })),
    ),
    pages: copies.flatMap((copy) =>
      source.pages.map((page) => ({
        ...page,
        id: page.id + copy * pageMax,
        folderId: page.folderId === null ? null : page.folderId + copy * folderMax,
        name: marked(page.name, copy),
      })),
    ),
    pageThreads: copies.flatMap((copy) =>
      source.pageThreads.map((thread) => ({
        ...thread,
        id: thread.id + copy * threadMax,
        pageId: thread.pageId + copy * pageMax,
        comments: thread.comments.map((comment) => ({
          ...comment,
          id: comment.id + copy * pageCommentMax,
        })),
      })),
    ),
    ticketComments: copies.flatMap((copy) =>
      source.ticketComments.map((comment) => ({
        ...comment,
        id: comment.id + copy * ticketCommentMax,
        ticketId: comment.ticketId + copy * ticketMax,
      })),
    ),
  };
}

function textSize(path: string): { items: string; mb: number } {
  const db = new Database(path, { readonly: true });
  const count = (table: string) =>
    db.query<{ n: number }, []>(`SELECT count(*) AS n FROM ${table}`).get()?.n ?? 0;
  const bytes =
    db
      .query<{ b: number }, []>(
        `SELECT (SELECT total(length(CAST(title AS BLOB)) + ifnull(length(CAST(description AS BLOB)), 0)) FROM ticket)
         + (SELECT total(length(CAST(name AS BLOB)) + ifnull(length(CAST(body AS BLOB)), 0)) FROM page)
         + (SELECT total(length(CAST(body AS BLOB))) FROM ticket_comment)
         + (SELECT total(length(CAST(body AS BLOB))) FROM page_comment) AS b`,
      )
      .get()?.b ?? 0;
  const items =
    `${count("ticket")} tickets, ${count("page")} pages, ` +
    `${count("ticket_comment")} ticket comments, ${count("page_comment")} page comments`;
  db.close();
  return { items, mb: bytes / 1e6 };
}

async function timed(argv: readonly string[]): Promise<number> {
  const start = performance.now();
  const child = Bun.spawn([...argv], { env, cwd: home, stdout: "pipe", stderr: "pipe" });
  const [exitCode, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
    new Response(child.stdout).arrayBuffer(),
  ]);
  const ms = performance.now() - start;
  if (exitCode !== 0) throw new Error(`${argv.join(" ")} exited ${exitCode}: ${stderr}`);
  return ms;
}

const TIME = process.platform === "darwin" ? ["/usr/bin/time", "-l"] : ["/usr/bin/time", "-v"];

/** Peak resident memory in MB, from `/usr/bin/time`; NaN where it gives none. */
async function peakMb(argv: readonly string[]): Promise<number> {
  let child: ReturnType<typeof Bun.spawn<"ignore", "pipe", "pipe">>;
  try {
    child = Bun.spawn([...TIME, ...argv], { env, cwd: home, stdout: "pipe", stderr: "pipe" });
  } catch {
    return Number.NaN;
  }
  const [exitCode, stderr] = await Promise.all([
    child.exited,
    new Response(child.stderr).text(),
    new Response(child.stdout).arrayBuffer(),
  ]);
  if (exitCode !== 0) throw new Error(`${argv.join(" ")} exited ${exitCode}: ${stderr}`);
  const mac = /(\d+)\s+maximum resident set size/.exec(stderr);
  if (mac?.[1] !== undefined) return Number(mac[1]) / 1e6;
  const linux = /Maximum resident set size \(kbytes\): (\d+)/.exec(stderr);
  if (linux?.[1] !== undefined) return (Number(linux[1]) * 1024) / 1e6;
  return Number.NaN;
}

async function measure(argv: readonly string[]): Promise<{ ms: number; mb: number }> {
  await timed(argv);
  const times: number[] = [];
  for (let run = 0; run < RUNS; run++) times.push(await timed(argv));
  const peaks: number[] = [];
  for (let run = 0; run < MEMORY_RUNS; run++) peaks.push(await peakMb(argv));
  return { ms: median(times), mb: median(peaks) };
}

const cell = (value: number, digits: number) =>
  Number.isNaN(value) ? "n/a".padStart(9) : value.toFixed(digits).padStart(9);

try {
  const source = readDumpFile(dumpArgument);
  console.log(
    `bun ${Bun.version}, ${process.platform} ${process.arch}, ` +
      `${RUNS} timed runs and ${MEMORY_RUNS} memory runs each, medians`,
  );
  const empty = await measure([process.execPath, EMPTY]);
  console.log(`empty script: ${empty.ms.toFixed(1)} ms, ${cell(empty.mb, 0).trim()} MB`);
  for (const times of SIZES) {
    const name = `bench-${times}x`;
    const { id } = await load(scaled(source, times, name), { env: { HACOPA_HOME: home } });
    const database = projectDatabasePath(id, { HACOPA_HOME: home });
    const size = textSize(database);
    console.log(`\n${times}x: ${size.items}; ${size.mb.toFixed(1)} MB of text`);
    console.log(
      `  ${"query".padEnd(16)}${"hacopa ms".padStart(10)}${"bare ms".padStart(10)}` +
        `${"hacopa MB".padStart(10)}${"bare MB".padStart(10)}`,
    );
    for (const words of QUERIES) {
      const hacopa = await measure([
        process.execPath,
        join(REPO, "src/main.ts"),
        "search",
        ...words,
        "--json",
        // The bare scan reads every row, archived ones included.
        "--include-archived",
        "--project",
        name,
      ]);
      const bare = await measure([process.execPath, BARE, database, ...words]);
      console.log(
        `  ${words.join(" ").padEnd(16)} ${cell(hacopa.ms, 1)} ${cell(bare.ms, 1)}` +
          ` ${cell(hacopa.mb, 0)} ${cell(bare.mb, 0)}`,
      );
    }
  }
} finally {
  rmSync(home, { recursive: true, force: true });
}
