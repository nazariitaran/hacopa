import { Database } from "bun:sqlite";
import { afterEach, describe, expect, test } from "bun:test";
import { copyFileSync, mkdtempSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { projectDatabasePath } from "../../../src/store/paths.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { BASELINE_VERSION } from "../../../src/store/sqlite/migrations.ts";
import {
  createProjectDatabase,
  openProjectDatabase,
} from "../../../src/store/sqlite/sqlite-store.ts";
import { newProject } from "../contract/helpers.ts";

const WORKER = join(import.meta.dir, "worker.ts");
const PROCESSES = 8;

class Worker {
  readonly #process: Bun.Subprocess<"pipe", "pipe", "inherit">;
  readonly #lines: AsyncGenerator<string>;

  constructor(args: string[]) {
    this.#process = Bun.spawn([process.execPath, WORKER, ...args], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "inherit",
      env: { ...process.env },
    });
    this.#lines = Worker.#split(this.#process.stdout);
  }

  static async *#split(stream: ReadableStream<Uint8Array>): AsyncGenerator<string> {
    const decoder = new TextDecoder();
    let buffer = "";
    for await (const chunk of stream) {
      buffer += decoder.decode(chunk, { stream: true });
      for (let end = buffer.indexOf("\n"); end >= 0; end = buffer.indexOf("\n")) {
        yield buffer.slice(0, end);
        buffer = buffer.slice(end + 1);
      }
    }
  }

  send(line: string): void {
    this.#process.stdin.write(`${line}\n`);
    this.#process.stdin.flush();
  }

  async receive(): Promise<string> {
    const next = await this.#lines.next();
    return next.done ? "error none the worker exited" : next.value;
  }

  async exited(): Promise<number> {
    this.#process.stdin.end();
    return this.#process.exited;
  }

  kill(): void {
    this.#process.kill();
  }
}

let workers: Worker[] = [];

afterEach(() => {
  for (const worker of workers) worker.kill();
  workers = [];
});

function start(args: string[]): Worker {
  const worker = new Worker(args);
  workers.push(worker);
  return worker;
}

interface Created {
  names: string[];
  version: unknown;
  settings: unknown;
  statuses: unknown;
}

function schemaOf(path: string): Created {
  const db = new Database(path, { readonly: true });
  const result = {
    names: db
      .query<{ name: string }, []>("SELECT name FROM sqlite_schema ORDER BY name")
      .all()
      .map((row) => row.name),
    version: db.query("PRAGMA user_version").get(),
    settings: db.query("SELECT count(*) AS n FROM setting").get(),
    statuses: db.query("SELECT count(*) AS n FROM status").get(),
  };
  db.close();
  return result;
}

describe("several processes at once", () => {
  test(`${PROCESSES} processes create the same brand-new database, for 50 rounds`, async () => {
    const reference = newProject();
    await (await createProjectDatabase(reference)).close();
    const expected = schemaOf(projectDatabasePath(reference.id));
    expect(expected.version).toEqual({ user_version: SCHEMA_VERSION });
    expect(expected.statuses).toEqual({ n: 4 });

    const creators = Array.from({ length: PROCESSES }, () => start(["create"]));
    for (let round = 0; round < 50; round++) {
      const id = Bun.randomUUIDv7();
      for (const creator of creators) creator.send(id);
      const replies = await Promise.all(creators.map((creator) => creator.receive()));
      expect({ round, replies }).toEqual({ round, replies: Array(PROCESSES).fill("ok") });
      expect(schemaOf(projectDatabasePath(id))).toEqual(expected);
    }
    expect(await Promise.all(creators.map((creator) => creator.exited()))).toEqual(
      Array(PROCESSES).fill(0),
    );
  }, 60_000);

  test(`${PROCESSES} processes open the same older database: one migrates it and makes one copy, for 20 rounds`, async () => {
    const base = process.env.HACOPA_HOME;
    if (base === undefined) throw new Error("tests/preload.ts sets HACOPA_HOME");
    const openers = Array.from({ length: PROCESSES }, () => start(["migrate"]));
    for (let round = 0; round < 20; round++) {
      const folder = mkdtempSync(join(base, "migrate-"));
      const path = join(folder, "project.db");
      copyFileSync(join(import.meta.dir, "../../fixtures/databases/project-v1.db"), path);
      for (const opener of openers) opener.send(path);
      const replies = await Promise.all(openers.map((opener) => opener.receive()));
      expect({ round, replies }).toEqual({ round, replies: Array(PROCESSES).fill("ok") });
      const db = new Database(path, { readonly: true });
      const version = db.query("PRAGMA user_version").get();
      const columns = db.query<{ name: string }, []>("PRAGMA table_info(ticket)").all();
      db.close();
      expect(version).toEqual({ user_version: BASELINE_VERSION + 1 });
      expect(columns.filter((column) => column.name === "estimate")).toHaveLength(1);
      expect(readdirSync(folder).filter((name) => name.startsWith("project-v"))).toHaveLength(1);
    }
    expect(await Promise.all(openers.map((opener) => opener.exited()))).toEqual(
      Array(PROCESSES).fill(0),
    );
  }, 60_000);

  test(`${PROCESSES} writers and a reader on one database lose no write`, async () => {
    const project = newProject();
    await (await createProjectDatabase(project)).close();
    const path = projectDatabasePath(project.id);

    const count = 200;
    const writers = Array.from({ length: PROCESSES }, (_, n) =>
      start(["write", path, `w${n}`, String(count)]),
    );
    const reader = start(["read", path]);
    const everyone = [...writers, reader];
    expect(await Promise.all(everyone.map((worker) => worker.receive()))).toEqual(
      Array(PROCESSES + 1).fill("ready"),
    );
    for (const worker of everyone) worker.send("go");
    expect(await Promise.all(writers.map((writer) => writer.receive()))).toEqual(
      Array(PROCESSES).fill("ok"),
    );
    reader.send("stop");
    expect(await reader.receive()).toMatch(/^ok [1-9]\d*$/);
    expect(await Promise.all(everyone.map((worker) => worker.exited()))).toEqual(
      Array(PROCESSES + 1).fill(0),
    );

    const db = new Database(path, { readonly: true });
    const rows = db
      .query<{ title: string; rank: string }, []>("SELECT title, rank FROM ticket ORDER BY rank")
      .all();
    db.close();
    const titles = writers.flatMap((_, w) => Array.from({ length: count }, (_, n) => `w${w} ${n}`));
    expect(rows.map((row) => row.title).sort()).toEqual(titles.sort());
    expect(rows.map((row) => row.rank)).toEqual(rows.map((_, n) => String(n).padStart(8, "0")));
  }, 60_000);

  test(`${PROCESSES} processes create 100 tickets each while a reader lists: ids 1 to 800`, async () => {
    const project = newProject();
    await (await createProjectDatabase(project)).close();
    const count = 100;
    const creators = Array.from({ length: PROCESSES }, (_, n) =>
      start(["create-tickets", project.id, `w${n}`, String(count)]),
    );
    const reader = start(["list-tickets", project.id]);
    const everyone = [...creators, reader];
    expect(await Promise.all(everyone.map((worker) => worker.receive()))).toEqual(
      Array(PROCESSES + 1).fill("ready"),
    );
    for (const worker of everyone) worker.send("go");
    expect(await Promise.all(creators.map((creator) => creator.receive()))).toEqual(
      Array(PROCESSES).fill("ok"),
    );
    reader.send("stop");
    expect(await reader.receive()).toMatch(/^ok [1-9]\d*$/);
    expect(await Promise.all(everyone.map((worker) => worker.exited()))).toEqual(
      Array(PROCESSES + 1).fill(0),
    );

    const store = await openProjectDatabase(project.id);
    try {
      const tickets = await store.listTickets();
      const total = PROCESSES * count;
      expect(tickets.map((t) => t.id)).toEqual(Array.from({ length: total }, (_, n) => n + 1));
      const titles = creators.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `w${w} ${n}`),
      );
      expect(tickets.map((t) => t.title).sort()).toEqual(titles.sort());
    } finally {
      await store.close();
    }
  }, 60_000);

  test(`${PROCESSES} processes create pages and write bodies at once: no error and no lost write`, async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      await store.createPage({ name: "Shared" }, Date.now());
      const count = 25;
      const writers = Array.from({ length: PROCESSES }, (_, n) =>
        start(["pages", project.id, `w${n}`, String(count)]),
      );
      expect(await Promise.all(writers.map((w) => w.receive()))).toEqual(
        Array(PROCESSES).fill("ready"),
      );
      for (const writer of writers) writer.send("go");
      expect(await Promise.all(writers.map((w) => w.receive()))).toEqual(
        Array(PROCESSES).fill("ok"),
      );
      expect(await Promise.all(writers.map((w) => w.exited()))).toEqual(Array(PROCESSES).fill(0));

      const names = writers.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `w${w} ${n}`),
      );
      const pages = await store.readAllPages();
      const bodies = new Map(pages.map((page) => [page.name, page.body]));
      expect(pages).toHaveLength(names.length + 1);
      for (const name of names) expect(bodies.get(name)).toBe(`${name} second`);
      expect((bodies.get("Shared") ?? "").split("\n").filter(Boolean).sort()).toEqual(
        [...names].sort(),
      );
    } finally {
      await store.close();
    }
  }, 60_000);

  test(`${PROCESSES} processes create page threads, replies, and ticket comments at once: no lost write`, async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      const page = await store.createPage({ name: "Spec", body: "Hello world" }, Date.now());
      const sharedThread = await store.createPageThread(
        page.id,
        [
          {
            segmentKey: "p:0",
            start: 0,
            end: 5,
            quote: "Hello",
            prefix: "",
            suffix: " world",
            detached: false,
          },
        ],
        "opening",
        null,
        Date.now(),
      );
      const ticket = await store.createTicket({ title: "Track" }, Date.now());

      const count = 25;
      const writers = Array.from({ length: PROCESSES }, (_, n) =>
        start([
          "comments",
          project.id,
          `w${n}`,
          String(count),
          String(page.id),
          String(sharedThread.id),
          String(ticket.id),
        ]),
      );
      expect(await Promise.all(writers.map((w) => w.receive()))).toEqual(
        Array(PROCESSES).fill("ready"),
      );
      for (const writer of writers) writer.send("go");
      expect(await Promise.all(writers.map((w) => w.receive()))).toEqual(
        Array(PROCESSES).fill("ok"),
      );
      expect(await Promise.all(writers.map((w) => w.exited()))).toEqual(Array(PROCESSES).fill(0));

      const total = PROCESSES * count;
      const threads = await store.listPageThreads({ page: page.id });
      expect(threads).toHaveLength(total + 1);
      const updatedShared = await store.getPageThread(sharedThread.id);
      expect(updatedShared.comments).toHaveLength(total + 1);
      const ticketComments = await store.listTicketComments(ticket.id);
      expect(ticketComments).toHaveLength(total);

      const expectedThreads = writers.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `thread w${w} ${n}`),
      );
      const expectedReplies = writers.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `reply w${w} ${n}`),
      );
      const expectedTicket = writers.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `ticket w${w} ${n}`),
      );
      expect(
        threads
          .filter((t) => t.id !== sharedThread.id)
          .map((t) => t.comments[0]?.body ?? "")
          .sort(),
      ).toEqual(expectedThreads.sort());
      expect(
        updatedShared.comments
          .slice(1)
          .map((c) => c.body)
          .sort(),
      ).toEqual(expectedReplies.sort());
      expect(ticketComments.map((c) => c.body).sort()).toEqual(expectedTicket.sort());
    } finally {
      await store.close();
    }
  }, 60_000);

  test(`${PROCESSES} processes create milestones and put tickets in them at once: no lost write`, async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      const count = 25;
      for (let n = 0; n < PROCESSES * count; n++) {
        await store.createTicket({ title: `t${n}` }, Date.now());
      }
      const writers = Array.from({ length: PROCESSES }, (_, w) =>
        start(["milestones", project.id, `w${w}`, String(count), String(w * count + 1)]),
      );
      expect(await Promise.all(writers.map((w) => w.receive()))).toEqual(
        Array(PROCESSES).fill("ready"),
      );
      for (const writer of writers) writer.send("go");
      expect(await Promise.all(writers.map((w) => w.receive()))).toEqual(
        Array(PROCESSES).fill("ok"),
      );
      expect(await Promise.all(writers.map((w) => w.exited()))).toEqual(Array(PROCESSES).fill(0));

      const total = PROCESSES * count;
      const milestones = await store.listMilestones();
      const expected = writers.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `w${w} ${n}`),
      );
      expect(milestones.map((m) => m.name).sort()).toEqual([...expected].sort());
      expect(milestones.map((m) => m.position)).toEqual(Array.from({ length: total }, (_, n) => n));
      expect(milestones.every((m) => m.tickets === 1)).toBe(true);
      const tickets = await store.listTickets();
      expect(tickets.map((t) => t.milestone)).toEqual(expected);
    } finally {
      await store.close();
    }
  }, 60_000);

  test(`${PROCESSES} processes write plans while tickets and milestones they name are deleted: no lost write`, async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      const count = 20;
      const doomed = 40;
      const doomedMilestones = 20;
      await store.createMilestone("Kept");
      for (let n = 0; n < doomedMilestones; n++) await store.createMilestone(`Doomed ${n}`);
      for (let n = 0; n < PROCESSES + doomed; n++) {
        await store.createTicket({ title: `t${n}` }, Date.now());
      }
      const firstDoomed = PROCESSES + 1;
      const writers = Array.from({ length: PROCESSES }, (_, w) =>
        start([
          "plans",
          project.id,
          `w${w}`,
          ...[count, w * count, w + 1, firstDoomed, doomed, doomedMilestones].map(String),
        ]),
      );
      const deleter = start([
        "delete-doomed",
        project.id,
        ...[firstDoomed, doomed, doomedMilestones].map(String),
      ]);
      const everyone = [...writers, deleter];
      expect(await Promise.all(everyone.map((w) => w.receive()))).toEqual(
        Array(PROCESSES + 1).fill("ready"),
      );
      for (const worker of everyone) worker.send("go");
      const replies = await Promise.all(writers.map((w) => w.receive()));
      for (const line of replies) expect(line).toMatch(/^ok \d+$/);
      expect(await deleter.receive()).toBe(`ok ${doomed + doomedMilestones}`);
      expect(await Promise.all(everyone.map((w) => w.exited()))).toEqual(
        Array(PROCESSES + 1).fill(0),
      );

      expect((await store.listTickets()).map((t) => t.id)).toEqual(
        Array.from({ length: PROCESSES }, (_, n) => n + 1),
      );
      expect((await store.listMilestones()).map((m) => m.name)).toEqual(["Kept"]);
      const plans = await store.listPlans();
      const expected = writers.flatMap((_, w) =>
        Array.from({ length: count }, (_, n) => `w${w} ${n}`),
      );
      expect(plans.map((p) => p.name).sort()).toEqual([...expected].sort());
      const doomedIds = new Set(Array.from({ length: doomed }, (_, n) => firstDoomed + n));
      for (const plan of plans) {
        const writer = Number(plan.name.slice(1, plan.name.indexOf(" ")));
        const held = (await store.getPlan(plan.id)).tickets.map((t) => t.id);
        expect({ name: plan.name, lanes: plan.lanes, held }).toEqual({
          name: plan.name,
          lanes: "assignee",
          held: [writer + 1],
        });
        expect(plan.filter).toContain('"Kept"');
        for (const missing of plan.missing) {
          if (missing.field === "id") expect(doomedIds.has(missing.value)).toBe(true);
          else expect(`${missing.field} ${missing.value}`).toMatch(/^milestone Doomed \d+$/);
        }
      }
    } finally {
      await store.close();
    }
  }, 60_000);

  test("two processes update one ticket with the same etag at once: one succeeds, one conflicts", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      const updaters = [start(["update-ticket", project.id]), start(["update-ticket", project.id])];
      expect(await Promise.all(updaters.map((u) => u.receive()))).toEqual(["ready", "ready"]);
      for (let round = 0; round < 50; round++) {
        const ticket = await store.createTicket({ title: "race" }, Date.now());
        for (const [n, updater] of updaters.entries()) {
          updater.send(`${ticket.id} ${ticket.etag} by-${n}`);
        }
        const replies = await Promise.all(updaters.map((u) => u.receive()));
        const won = replies.filter((reply) => reply.startsWith("ok "));
        const lost = replies.filter((reply) => reply.startsWith("error conflict "));
        expect({ round, won: won.length, lost: lost.length }).toEqual({ round, won: 1, lost: 1 });
        const stored = await store.getTicket(ticket.id);
        expect(`ok ${stored.etag}`).toBe(won[0] ?? "");
        expect(stored.title).toBe(`by-${replies.indexOf(won[0] ?? "")}`);
      }
      expect(await Promise.all(updaters.map((u) => u.exited()))).toEqual([0, 0]);
    } finally {
      await store.close();
    }
  }, 60_000);

  test("two processes each move a different ticket to the top at once: both succeed, ranks differ", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      for (let n = 1; n <= 10; n++) await store.createTicket({ title: `t${n}` }, Date.now());
      const movers = [start(["move-to-top", project.id]), start(["move-to-top", project.id])];
      expect(await Promise.all(movers.map((m) => m.receive()))).toEqual(["ready", "ready"]);
      const db = new Database(projectDatabasePath(project.id), { readonly: true });
      try {
        for (let round = 0; round < 50; round++) {
          const before = (await store.listTickets()).map((t) => t.id);
          const pair = [before[2 + (round % 4)] ?? 0, before[7 + (round % 3)] ?? 0];
          for (const [n, mover] of movers.entries()) mover.send(String(pair[n]));
          const replies = await Promise.all(movers.map((m) => m.receive()));
          expect({ round, replies }).toEqual({ round, replies: ["ok", "ok"] });
          const after = (await store.listTickets()).map((t) => t.id);
          expect([...after.slice(0, 2)].sort()).toEqual([...pair].sort());
          expect(after.slice(2)).toEqual(before.filter((id) => !pair.includes(id)));
          const ranks = db
            .query<{ rank: string }, []>("SELECT rank FROM ticket ORDER BY rank")
            .all()
            .map((row) => row.rank);
          expect(new Set(ranks).size).toBe(10);
        }
      } finally {
        db.close();
      }
      expect(await Promise.all(movers.map((m) => m.exited()))).toEqual([0, 0]);
    } finally {
      await store.close();
    }
  }, 60_000);

  test("two processes add 1 -> 2 and 2 -> 1 at once, for 200 rounds: never both", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      const adders = [start(["add-dependency", project.id]), start(["add-dependency", project.id])];
      expect(await Promise.all(adders.map((a) => a.receive()))).toEqual(["ready", "ready"]);
      for (let round = 0; round < 200; round++) {
        const one = (await store.createTicket({ title: "one" }, Date.now())).id;
        const two = (await store.createTicket({ title: "two" }, Date.now())).id;
        adders[0]?.send(`${one} ${two}`);
        adders[1]?.send(`${two} ${one}`);
        const replies = (await Promise.all(adders.map((a) => a.receive()))).sort();
        expect({ round, replies }).toEqual({ round, replies: ["ok", "refused validation cycle"] });
        const edges = [
          (await store.getTicket(one)).dependsOn,
          (await store.getTicket(two)).dependsOn,
        ];
        expect({ round, edges: edges.flat().length }).toEqual({ round, edges: 1 });
      }
      expect(await Promise.all(adders.map((a) => a.exited()))).toEqual([0, 0]);
    } finally {
      await store.close();
    }
  }, 60_000);

  test("a status write looks its name up after another process's rename commits", async () => {
    const project = newProject();
    const store = await createProjectDatabase(project);
    try {
      const renamer = start(["rename", projectDatabasePath(project.id), "To do", "Next", "300"]);
      expect(await renamer.receive()).toBe("held");
      // A lookup made before the write lock was taken would still see "To do" and miss "Next".
      expect((await store.renameStatus("Next", "Later")).name).toBe("Later");
      expect(await renamer.receive()).toBe("ok");
      expect((await store.listStatuses()).map((s) => s.name)).toContain("Later");
    } finally {
      await store.close();
    }
  }, 30_000);
});
