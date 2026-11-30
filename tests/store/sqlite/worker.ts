// A process for the concurrency tests. It talks over stdin and stdout, one line per message, so
// the test can start every process's work at the same moment.
//
//   create                       for each id read from stdin: create that project, reply "ok"
//   write <path> <name> <count>  after "go": insert <count> tickets, one write each, reply "ok"
//   read <path>                  after "go": read in a loop until "stop", reply "ok <reads>"
//   rename <path> <from> <to> <ms>
//                                rename a status in a write transaction, reply "held", commit
//                                <ms> later, reply "ok"
//   create-tickets <project id> <name> <count>
//                                after "go": create <count> tickets through the service, reply "ok"
//   list-tickets <project id>    after "go": list tickets in a loop until "stop", checking that the
//                                list never shrinks and is in id order, reply "ok <reads>"
//   update-ticket <project id>   for each "<id> <etag> <title>" read from stdin: set the title if the
//                                etag still matches, reply "ok <new etag>"
//   move-to-top <project id>     for each ticket id read from stdin: move it to the top, reply "ok"
//   add-dependency <project id>  for each "<id> <depends on>" read from stdin: add the dependency,
//                                reply "ok", or "refused <code> <rule>" when it is refused
//   pages <project id> <name> <count>
//                                after "go": create <count> pages, write each a second body, and
//                                append <count> lines to the page Shared, each against the etag
//                                it read and again on conflict, reply "ok"
//   comments <project id> <name> <count> <page id> <thread id> <ticket id>
//                                after "go": create <count> page threads, <count> replies on the
//                                shared thread, and <count> comments on the ticket, reply "ok"
//   milestones <project id> <name> <count> <first ticket id>
//                                after "go": create the milestones "<name> <n>" for n below
//                                <count>, each followed by putting ticket <first ticket id> + n in
//                                it by its name in upper case, reply "ok"
//   plans <project id> <name> <count> <offset> <kept ticket> <first doomed ticket>
//         <doomed tickets> <doomed milestones>
//                                after "go": create the plans "<name> <n>" for n below <count>,
//                                each including <kept ticket> and the milestone Kept and naming
//                                one doomed ticket and one doomed milestone ("Doomed <n>") in each
//                                list, chosen by <offset> + n; a list item refused as unknown is
//                                dropped and the create tried again. Then turn each plan's lanes
//                                on against the etag its create gave, and again against the one
//                                read after each conflict. Reply
//                                "ok <conflicts>"
//   delete-doomed <project id> <first doomed ticket> <doomed tickets> <doomed milestones>
//                                after "go": delete the doomed tickets and milestones in turn,
//                                reply "ok <plans changed>"
//
// A failure replies "error <code> <message>".

import type { Database } from "bun:sqlite";
import { homedir } from "node:os";
import { join, relative } from "node:path";
import { HacopaError } from "../../../src/core/errors.ts";
import { isProjectId } from "../../../src/core/ids.ts";
import {
  addTicketComment,
  createPageThread,
  replyToPageThread,
} from "../../../src/service/comments.ts";
import { handleFor, type ProjectHandle } from "../../../src/service/handle.ts";
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
} from "../../../src/service/milestones.ts";
import { createPage, getPage, writePageBody } from "../../../src/service/pages.ts";
import { createPlan, getPlan, updatePlan } from "../../../src/service/plans.ts";
import {
  createTicket,
  deleteTicket,
  listTickets,
  moveTicket,
  updateTicket,
} from "../../../src/service/tickets.ts";
import { dataFolder } from "../../../src/store/paths.ts";
import { openDatabaseFile, writeTransaction } from "../../../src/store/sqlite/database.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";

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

async function openHandle(id: string): Promise<ProjectHandle> {
  if (!isProjectId(id)) throw new Error("not a project id");
  return handleFor(id, "race", await openProjectDatabase(id));
}

async function createTickets(id: string, name: string, count: number): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  await nextLine();
  for (let n = 0; n < count; n++) await createTicket(project, { title: `${name} ${n}` });
  await project.close();
  reply("ok");
}

async function listInLoop(id: string): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  await nextLine();
  let stopped = false;
  void nextLine().then(() => {
    stopped = true;
  });
  let reads = 0;
  let last = 0;
  while (!stopped) {
    const ids = (await listTickets(project)).map((t) => t.id);
    if (ids.length < last) throw new Error(`the ticket count fell from ${last} to ${ids.length}`);
    if (ids.some((ticket, n) => ticket !== n + 1)) throw new Error("the list is not ids 1 to n");
    last = ids.length;
    reads++;
    await Bun.sleep(1);
  }
  await project.close();
  reply(`ok ${reads}`);
}

async function updateEach(id: string): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  for (let line = await nextLine(); line !== undefined; line = await nextLine()) {
    if (line === "") continue;
    const [ticket = "", etag = "", title = ""] = line.split(" ");
    try {
      reply(`ok ${(await updateTicket(project, Number(ticket), { title }, etag)).etag}`);
    } catch (error) {
      reply(describe(error));
    }
  }
  await project.close();
}

async function moveEachToTop(id: string): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  for (let line = await nextLine(); line !== undefined; line = await nextLine()) {
    if (line === "") continue;
    try {
      await moveTicket(project, Number(line), "top");
      reply("ok");
    } catch (error) {
      reply(describe(error));
    }
  }
  await project.close();
}

async function addEach(id: string): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  for (let line = await nextLine(); line !== undefined; line = await nextLine()) {
    if (line === "") continue;
    const [ticket = "", dependsOn = ""] = line.split(" ");
    try {
      await updateTicket(project, Number(ticket), { addDeps: [Number(dependsOn)] });
      reply("ok");
    } catch (error) {
      if (!(error instanceof HacopaError)) throw error;
      reply(`refused ${error.code} ${String(error.details.rule)}`);
    }
  }
  await project.close();
}

async function writePages(id: string, name: string, count: number): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  await nextLine();
  for (let n = 0; n < count; n++) {
    await createPage(project, { name: `${name} ${n}`, body: `${name} ${n} first` });
  }
  for (let n = 0; n < count; n++) {
    await writePageBody(project, `${name} ${n}`, `${name} ${n} second`);
  }
  for (let n = 0; n < count; n++) {
    for (;;) {
      const shared = await getPage(project, "Shared");
      try {
        await writePageBody(project, "Shared", `${shared.body ?? ""}${name} ${n}\n`, shared.etag);
        break;
      } catch (error) {
        if (!(error instanceof HacopaError) || error.code !== "conflict") throw error;
      }
    }
  }
  await project.close();
  reply("ok");
}

async function writeComments(
  id: string,
  name: string,
  count: number,
  pageId: number,
  threadId: number,
  ticketId: number,
): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  await nextLine();
  const anchor = {
    segmentKey: "p:0",
    start: 0,
    end: 5,
    quote: "Hello",
    prefix: "",
    suffix: " world",
    detached: false,
  };
  for (let n = 0; n < count; n++) {
    await createPageThread(project, pageId, [anchor], `thread ${name} ${n}`, name);
    await replyToPageThread(project, threadId, `reply ${name} ${n}`, name);
    await addTicketComment(project, ticketId, `ticket ${name} ${n}`, name);
  }
  await project.close();
  reply("ok");
}

async function writeMilestones(
  id: string,
  name: string,
  count: number,
  firstTicket: number,
): Promise<void> {
  const project = await openHandle(id);
  reply("ready");
  await nextLine();
  for (let n = 0; n < count; n++) {
    await createMilestone(project, `${name} ${n}`);
    await updateTicket(project, firstTicket + n, { milestone: `${name} ${n}`.toUpperCase() });
  }
  await project.close();
  reply("ok");
}

function refusedItem(error: unknown): { id?: number; name?: string } | undefined {
  if (!(error instanceof HacopaError) || error.code !== "validation") return undefined;
  const { rule, id, name } = error.details;
  if (rule === "unknown-ticket" && typeof id === "number") return { id };
  if (rule === "unknown-milestone" && typeof name === "string") return { name };
  return undefined;
}

async function writePlans(id: string, args: readonly number[], name: string): Promise<void> {
  const [count = 0, offset = 0, kept = 0, firstDoomed = 0, doomed = 1, milestones = 1] = args;
  const project = await openHandle(id);
  reply("ready");
  await nextLine();
  const doomedTicket = (n: number) => firstDoomed + (n % doomed);
  const doomedMilestone = (n: number) => `Doomed ${n % milestones}`;
  const created: { id: number; etag: string }[] = [];
  for (let n = 0; n < count; n++) {
    const seed = offset + n;
    let tickets = { include: [kept, doomedTicket(seed)], exclude: [doomedTicket(seed + 1)] };
    let named = { include: ["Kept", doomedMilestone(seed)], exclude: [doomedMilestone(seed + 1)] };
    for (;;) {
      try {
        const plan = await createPlan(project, {
          name: `${name} ${n}`,
          include: { tickets: tickets.include, milestones: named.include },
          exclude: { tickets: tickets.exclude, milestones: named.exclude },
        });
        created.push({ id: plan.id, etag: plan.etag });
        break;
      } catch (error) {
        const item = refusedItem(error);
        if (item === undefined) throw error;
        const keep = (each: number) => each !== item.id;
        const keepName = (each: string) => each !== item.name;
        tickets = { include: tickets.include.filter(keep), exclude: tickets.exclude.filter(keep) };
        named = {
          include: named.include.filter(keepName),
          exclude: named.exclude.filter(keepName),
        };
      }
    }
  }
  let conflicts = 0;
  for (const plan of created) {
    let etag = plan.etag;
    for (;;) {
      try {
        await updatePlan(project, plan.id, { lanes: "assignee" }, etag);
        break;
      } catch (error) {
        if (!(error instanceof HacopaError) || error.code !== "conflict") throw error;
        conflicts++;
        etag = (await getPlan(project, plan.id)).plan.etag;
      }
    }
  }
  await project.close();
  reply(`ok ${conflicts}`);
}

async function deleteDoomed(id: string, args: readonly number[]): Promise<void> {
  const [firstDoomed = 0, doomed = 0, milestones = 0] = args;
  const project = await openHandle(id);
  const milestoneIds = new Map((await listMilestones(project)).map((m) => [m.name, m.id]));
  reply("ready");
  await nextLine();
  let changed = 0;
  for (let n = 0; n < Math.max(doomed, milestones); n++) {
    if (n < doomed) changed += (await deleteTicket(project, firstDoomed + n)).changedPlanIds.length;
    if (n < milestones) {
      const doomedId = milestoneIds.get(`Doomed ${n}`) ?? 0;
      changed += (await deleteMilestone(project, doomedId)).changedPlanIds.length;
    }
    await Bun.sleep(2);
  }
  await project.close();
  reply(`ok ${changed}`);
}

const [role, path = "", ...args] = process.argv.slice(2);
try {
  if (role === "create") await create();
  else if (role === "create-tickets") {
    await createTickets(path, args[0] ?? "", Number(args[1] ?? 0));
  } else if (role === "list-tickets") await listInLoop(path);
  else if (role === "update-ticket") await updateEach(path);
  else if (role === "move-to-top") await moveEachToTop(path);
  else if (role === "add-dependency") await addEach(path);
  else if (role === "pages") await writePages(path, args[0] ?? "", Number(args[1] ?? 0));
  else if (role === "comments") {
    await writeComments(
      path,
      args[0] ?? "",
      Number(args[1] ?? 0),
      Number(args[2] ?? 0),
      Number(args[3] ?? 0),
      Number(args[4] ?? 0),
    );
  } else if (role === "milestones") {
    await writeMilestones(path, args[0] ?? "", Number(args[1] ?? 0), Number(args[2] ?? 0));
  } else if (role === "plans") {
    await writePlans(path, args.slice(1).map(Number), args[0] ?? "");
  } else if (role === "delete-doomed") await deleteDoomed(path, args.map(Number));
  else if (role === "write") await write(path, args[0] ?? "", Number(args[1] ?? 0));
  else if (role === "read") await read(path);
  else if (role === "rename") await rename(path, args[0] ?? "", args[1] ?? "", Number(args[2]));
  else throw new Error(`unknown role ${role}`);
} catch (error) {
  reply(describe(error));
  process.exit(1);
}
