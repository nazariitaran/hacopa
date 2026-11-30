import { beforeAll, describe, expect, test } from "bun:test";
import {
  type ErrorRow,
  expectErrorRow,
  newProject,
  noProject,
  ok,
  type Place,
  run,
} from "./project-calls.ts";

interface Status {
  readonly name: string;
}

async function names(place: Place): Promise<string[]> {
  return (ok(await run(["status", "list", "--json"], place)) as Status[]).map((s) => s.name);
}

/** Tickets 1 and 3 in In progress, 2 in Done. */
async function withTickets(): Promise<Place> {
  const place = await newProject();
  for (const status of ["In progress", "Done", "In progress"]) {
    ok(await run(["ticket", "create", "--title", "T", "--status", status, "--json"], place));
  }
  return place;
}

describe("the JSON contract", () => {
  test("list returns each status in order with its category, marking the starting one", async () => {
    const place = await newProject();
    expect(ok(await run(["status", "list", "--json"], place))).toEqual([
      {
        id: 1,
        name: "Backlog",
        category: "backlog",
        position: 0,
        isFixed: true,
        isStarting: false,
      },
      {
        id: 2,
        name: "To do",
        category: "unstarted",
        position: 1,
        isFixed: false,
        isStarting: true,
      },
      {
        id: 3,
        name: "In progress",
        category: "started",
        position: 2,
        isFixed: false,
        isStarting: false,
      },
      { id: 4, name: "Done", category: "complete", position: 3, isFixed: false, isStarting: false },
    ]);
  });

  test("add, rename, move and default", async () => {
    const place = await newProject();
    const added = ok(
      await run(["status", "add", "Review", "--category", "started", "--json"], place),
    );
    expect(added).toMatchObject({ id: 5, name: "Review", category: "started", position: 4 });
    const renamed = ok(await run(["status", "rename", "in progress", "Doing", "--json"], place));
    expect(renamed).toMatchObject({ id: 3, name: "Doing", category: "started", position: 2 });
    const moved = ok(await run(["status", "move", "review", "--after", "DOING", "--json"], place));
    expect((moved as Status[]).map((s) => s.name)).toEqual([
      "Backlog",
      "To do",
      "Doing",
      "Review",
      "Done",
    ]);
    expect((moved as unknown[])[3]).toMatchObject({ id: 5, name: "Review", position: 3 });
    ok(await run(["status", "move", "Review", "--before", "To do", "--json"], place));
    expect(await names(place)).toEqual(["Backlog", "Review", "To do", "Doing", "Done"]);
    const starting = ok(await run(["status", "default", "review", "--json"], place));
    expect(starting).toMatchObject({ id: 5, name: "Review", isStarting: true, position: 1 });
    const list = ok(await run(["status", "list", "--json"], place)) as { isStarting: boolean }[];
    expect(list.filter((s) => s.isStarting)).toEqual([starting as { isStarting: boolean }]);
    const ticket = ok(await run(["ticket", "create", "--title", "T", "--json"], place));
    expect(ticket).toMatchObject({ status: "Review" });
  });

  test('remove "In progress" moves its tickets to Backlog and lists them', async () => {
    const place = await withTickets();
    const before = ok(await run(["ticket", "show", "1", "--json"], place)) as { etag: string };
    const removal = ok(await run(["status", "remove", "In progress", "--json"], place));
    expect(removal).toMatchObject({
      removed: { id: 3, name: "In progress" },
      movedTo: { id: 1, name: "Backlog" },
      movedTicketIds: [1, 3],
    });
    const tickets = ok(await run(["ticket", "list", "--json"], place)) as {
      status: string;
      etag: string;
    }[];
    expect(tickets.map((t) => t.status)).toEqual(["Backlog", "Done", "Backlog"]);
    expect(tickets[0]?.etag).not.toBe(before.etag);
    expect(await names(place)).toEqual(["Backlog", "To do", "Done"]);
  });

  test("remove --move-to To do moves them to To do", async () => {
    const place = await withTickets();
    const removal = ok(
      await run(["status", "remove", "in progress", "--move-to", "to do", "--json"], place),
    );
    expect(removal).toMatchObject({
      removed: { name: "In progress" },
      movedTo: { name: "To do" },
      movedTicketIds: [1, 3],
    });
    const tickets = ok(await run(["ticket", "list", "--json"], place)) as { status: string }[];
    expect(tickets.map((t) => t.status)).toEqual(["To do", "Done", "To do"]);
  });

  test("remove of a status no ticket has moves none", async () => {
    const place = await withTickets();
    ok(await run(["status", "add", "Won't do", "--category", "complete", "--json"], place));
    const removal = ok(await run(["status", "remove", "Won't do", "--json"], place));
    expect(removal).toMatchObject({ movedTicketIds: [] });
  });
});

describe("human-readable output", () => {
  test("list, add, rename, move, remove and default", async () => {
    const place = await withTickets();
    expect((await run(["status", "list"], place)).stdout).toBe(
      "Backlog      backlog    fixed\nTo do        unstarted  starting\nIn progress  started\nDone         complete\n",
    );
    expect((await run(["status", "add", "Review", "--category", "started"], place)).stdout).toBe(
      "added status Review (started)\n",
    );
    expect((await run(["status", "rename", "REVIEW", "QA"], place)).stdout).toBe(
      "renamed the status to QA (started)\n",
    );
    expect((await run(["status", "move", "QA", "--before", "Done"], place)).stdout).toBe(
      "Backlog      backlog    fixed\nTo do        unstarted  starting\nIn progress  started\nQA           started\nDone         complete\n",
    );
    expect((await run(["status", "default", "QA"], place)).stdout).toBe(
      "new tickets start in QA\n",
    );
    expect((await run(["status", "remove", "In progress", "--move-to", "QA"], place)).stdout).toBe(
      "removed status In progress\n2 tickets moved to QA: 1, 3\n",
    );
    expect((await run(["status", "remove", "Done"], place)).stdout).toBe(
      "removed status Done\n1 ticket moved to Backlog: 2\n",
    );
    expect((await run(["status", "remove", "To do"], place)).stdout).toBe(
      "removed status To do\nno ticket was moved\n",
    );
  });
});

type Row = ErrorRow<"none">;

const ERROR_ROWS: readonly Row[] = [
  { name: "move: no place", argv: () => ["status", "move", "Done"], code: "usage" },
  {
    name: "move: no place with no project",
    argv: () => ["status", "move", "Done"],
    code: "usage",
    place: "none",
  },
  {
    name: "move: --before and --after",
    argv: () => ["status", "move", "Done", "--before", "To do", "--after", "To do"],
    code: "usage",
  },

  {
    name: "rename: no such status",
    argv: () => ["status", "rename", "Nope", "Next"],
    code: "not-found",
  },
  {
    name: "move: no such status",
    argv: () => ["status", "move", "Nope", "--before", "To do"],
    code: "not-found",
  },
  { name: "remove: no such status", argv: () => ["status", "remove", "Nope"], code: "not-found" },
  { name: "default: no such status", argv: () => ["status", "default", "Nope"], code: "not-found" },

  {
    name: "add: unknown category",
    argv: () => ["status", "add", "Review", "--category", "someday"],
    code: "validation",
    rule: "status-category",
  },
  {
    name: "add: the backlog category",
    argv: () => ["status", "add", "Review", "--category", "backlog"],
    code: "validation",
    rule: "backlog-category",
  },
  {
    name: "add: invalid name",
    argv: () => ["status", "add", " ", "--category", "started"],
    code: "validation",
    rule: "status-name",
  },
  {
    name: "rename: Backlog",
    argv: () => ["status", "rename", "Backlog", "Inbox"],
    code: "validation",
    rule: "fixed-status",
  },
  {
    name: "rename: to a blank name",
    argv: () => ["status", "rename", "Done", ""],
    code: "validation",
    rule: "status-name",
  },
  {
    name: "move: next to a status that does not exist",
    argv: () => ["status", "move", "Done", "--after", "Nope"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "move: next to itself",
    argv: () => ["status", "move", "Done", "--before", "done"],
    code: "validation",
    rule: "same-status",
  },
  {
    name: "remove: Backlog",
    argv: () => ["status", "remove", "Backlog"],
    code: "validation",
    rule: "fixed-status",
  },
  {
    name: "remove: the starting status",
    argv: () => ["status", "remove", "To do"],
    code: "validation",
    rule: "starting-status",
  },
  {
    name: "remove: --move-to a status that does not exist",
    argv: () => ["status", "remove", "Done", "--move-to", "Nope"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "remove: --move-to itself",
    argv: () => ["status", "remove", "Done", "--move-to", "DONE"],
    code: "validation",
    rule: "same-status",
  },

  {
    name: "add: a name in use, in another case",
    argv: () => ["status", "add", "to do", "--category", "started"],
    code: "name-taken",
  },
  {
    name: "rename: to a name in use",
    argv: () => ["status", "rename", "Done", "BACKLOG"],
    code: "name-taken",
  },
];

describe("every error path", () => {
  let project: Place;
  let none: Place;
  let before: unknown;

  beforeAll(async () => {
    project = await withTickets();
    before = ok(await run(["status", "list", "--json"], project));
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project);
  });

  test("leave the statuses and tickets as they were", async () => {
    expect(ok(await run(["status", "list", "--json"], project))).toEqual(before);
    const tickets = ok(await run(["ticket", "list", "--json"], project)) as { status: string }[];
    expect(tickets.map((t) => t.status)).toEqual(["In progress", "Done", "In progress"]);
  });
});
