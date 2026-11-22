// A process for the concurrency tests. It talks over stdin and stdout, one line per message, so
// the test can start every process's work at the same moment.
//
//   create                       for each id read from stdin: create that project, reply "ok"
//   write <path> <name> <count>  after "go": insert <count> tickets, one write each, reply "ok"
//   read <path>                  after "go": read in a loop until "stop", reply "ok <reads>"
//   rename <path> <from> <to> <ms>
//                                rename a status in a write transaction, reply "held", commit
//                                <ms> later, reply "ok"
//
// A failure replies "error <code> <message>".

import type { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { dataFolder } from "../../../src/store/paths.ts";
import { openDatabaseFile, writeTransaction } from "../../../src/store/sqlite/database.ts";
import { createProjectDatabase } from "../../../src/store/sqlite/sqlite-store.ts";

const inRealDataFolder = !relative(join(homedir(), ".hacopa"), dataFolder()).startsWith("..");
if (!process.env.HACOPA_HOME || inRealDataFolder) {
  process.stdout.write("error none the worker runs only with a temporary HACOPA_HOME\n");
  process.exit(1);
}

const stdin = console[Symbol.asyncIterator]();

async function nextLine(): Promise<string | undefined> {
  const next = await stdin.next();
  return next.done ? undefined : next.value;
}

function reply(line: string): void {
  process.stdout.write(`${line}\n`);
}

function describe(error: unknown): string {
  const code = error instanceof Error && "code" in error ? String(error.code) : "none";
  return `error ${code} ${error instanceof Error ? error.message : String(error)}`;
}

async function create(): Promise<void> {
  for (let id = await nextLine(); id !== undefined; id = await nextLine()) {
    if (id === "") continue;
    try {
      await (await createProjectDatabase({ id, name: "race" })).close();
      reply("ok");
    } catch (error) {
      reply(describe(error));
    }
  }
}

function insertTicket(db: Database, name: string, n: number): void {
  writeTransaction(db, () => {
    const row = db.query<{ count: number }, []>("SELECT count(*) AS count FROM ticket").get();
    const rank = String(row?.count ?? 0).padStart(8, "0");
    db.run(
      `INSERT INTO ticket (title, status_id, rank, created, updated, etag)
       VALUES (?, (SELECT min(id) FROM status), ?, ?, ?, 'aB3dE9')`,
      [`${name} ${n}`, rank, Date.now(), Date.now()],
    );
  });
}

async function write(path: string, name: string, count: number): Promise<void> {
  const db = await openDatabaseFile(path);
  reply("ready");
  await nextLine();
  for (let n = 0; n < count; n++) insertTicket(db, name, n);
  db.close();
  reply("ok");
}

async function read(path: string): Promise<void> {
  const db = await openDatabaseFile(path);
  reply("ready");
  await nextLine();
  let stopped = false;
  void nextLine().then(() => {
    stopped = true;
  });
  let reads = 0;
  let last = 0;
  while (!stopped) {
    const rows = db.query<{ rank: string }, []>("SELECT rank FROM ticket ORDER BY rank").all();
    if (rows.length < last) throw new Error(`the ticket count fell from ${last} to ${rows.length}`);
    last = rows.length;
    reads++;
    await Bun.sleep(1);
  }
  db.close();
  reply(`ok ${reads}`);
}

async function rename(path: string, from: string, to: string, holdMs: number): Promise<void> {
  const db = await openDatabaseFile(path);
  db.run("BEGIN IMMEDIATE");
  db.run("UPDATE status SET name = ? WHERE name = ?", [to, from]);
  reply("held");
  await Bun.sleep(holdMs);
  db.run("COMMIT");
  db.close();
  reply("ok");
}

const [role, path = "", ...args] = process.argv.slice(2);
try {
  if (role === "create") await create();
  else if (role === "write") await write(path, args[0] ?? "", Number(args[1] ?? 0));
  else if (role === "read") await read(path);
  else if (role === "rename") await rename(path, args[0] ?? "", args[1] ?? "", Number(args[2]));
  else throw new Error(`unknown role ${role}`);
} catch (error) {
  reply(describe(error));
  process.exit(1);
}
