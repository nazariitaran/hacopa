import { beforeAll, describe, expect, test } from "bun:test";
import {
  type ErrorRow,
  expectErrorRow,
  loggedText,
  newerSchemaProject,
  newProject,
  noProject,
  ok,
  type Place,
  run,
  stable,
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
    expect(ok(await run(["status", "list", "--json"], place))).toMatchInlineSnapshot(`
      [
        {
          "category": "backlog",
          "id": 1,
          "isFixed": true,
          "isStarting": false,
          "name": "Backlog",
          "position": 0,
        },
        {
          "category": "unstarted",
          "id": 2,
          "isFixed": false,
          "isStarting": true,
          "name": "Todo",
          "position": 1,
        },
        {
          "category": "started",
          "id": 3,
          "isFixed": false,
          "isStarting": false,
          "name": "In progress",
          "position": 2,
        },
        {
          "category": "complete",
          "id": 4,
          "isFixed": false,
          "isStarting": false,
          "name": "Done",
          "position": 3,
        },
        {
          "category": "complete",
          "id": 5,
          "isFixed": false,
          "isStarting": false,
          "name": "Won't do",
          "position": 4,
        },
      ]
    `);
  });

  test("add, rename, move and default", async () => {
    const place = await newProject();
    const added = ok(
      await run(["status", "add", "Review", "--category", "started", "--json"], place),
    );
    expect(added).toMatchInlineSnapshot(`
      {
        "category": "started",
        "id": 6,
        "isFixed": false,
        "isStarting": false,
        "name": "Review",
        "position": 5,
      }
    `);
    const renamed = ok(await run(["status", "rename", "in progress", "Doing", "--json"], place));
    expect(renamed).toMatchInlineSnapshot(`
      {
        "category": "started",
        "id": 3,
        "isFixed": false,
        "isStarting": false,
        "name": "Doing",
        "position": 2,
      }
    `);
    const moved = ok(await run(["status", "move", "review", "--after", "DOING", "--json"], place));
    expect((moved as Status[]).map((s) => s.name)).toEqual([
      "Backlog",
      "Todo",
      "Doing",
      "Review",
      "Done",
      "Won't do",
    ]);
    expect((moved as unknown[])[3]).toMatchInlineSnapshot(`
      {
        "category": "started",
        "id": 6,
        "isFixed": false,
        "isStarting": false,
        "name": "Review",
        "position": 3,
      }
    `);
    ok(await run(["status", "move", "Review", "--before", "Todo", "--json"], place));
    expect(await names(place)).toEqual(["Backlog", "Review", "Todo", "Doing", "Done", "Won't do"]);
    const starting = ok(await run(["status", "default", "review", "--json"], place));
    expect(starting).toMatchInlineSnapshot(`
      {
        "category": "started",
        "id": 6,
        "isFixed": false,
        "isStarting": true,
        "name": "Review",
        "position": 1,
      }
    `);
    const list = ok(await run(["status", "list", "--json"], place)) as { isStarting: boolean }[];
    expect(list.filter((s) => s.isStarting)).toEqual([starting as { isStarting: boolean }]);
    const ticket = ok(await run(["ticket", "create", "--title", "T", "--json"], place));
    expect(ticket).toMatchObject({ status: "Review" });
  });

  test('remove "In progress" moves its tickets to Backlog and lists them', async () => {
    const place = await withTickets();
    const before = ok(await run(["ticket", "show", "1", "--json"], place)) as { etag: string };
    const removal = ok(await run(["status", "remove", "In progress", "--json"], place));
    expect(removal).toMatchInlineSnapshot(`
      {
        "movedTicketIds": [
          1,
          3,
        ],
        "movedTo": {
          "category": "backlog",
          "id": 1,
          "isFixed": true,
          "isStarting": false,
          "name": "Backlog",
          "position": 0,
        },
        "removed": {
          "category": "started",
          "id": 3,
          "isFixed": false,
          "isStarting": false,
          "name": "In progress",
          "position": 2,
        },
      }
    `);
    const tickets = ok(await run(["ticket", "list", "--json"], place)) as {
      status: string;
      etag: string;
    }[];
    expect(tickets.map((t) => t.status)).toEqual(["Backlog", "Done", "Backlog"]);
    expect(tickets[0]?.etag).not.toBe(before.etag);
    expect(await names(place)).toEqual(["Backlog", "Todo", "Done", "Won't do"]);
  });

  test("remove --move-to Todo moves them to Todo", async () => {
    const place = await withTickets();
    const removal = ok(
      await run(["status", "remove", "in progress", "--move-to", "todo", "--json"], place),
    );
    expect(stable(removal)).toMatchObject({
      removed: { name: "In progress" },
      movedTo: { name: "Todo" },
      movedTicketIds: [1, 3],
    });
    const tickets = ok(await run(["ticket", "list", "--json"], place)) as { status: string }[];
    expect(tickets.map((t) => t.status)).toEqual(["Todo", "Done", "Todo"]);
  });

  test("remove of a status no ticket has moves none", async () => {
    const place = await withTickets();
    const removal = ok(await run(["status", "remove", "Won't do", "--json"], place));
    expect(removal).toMatchObject({ movedTicketIds: [] });
  });
});

describe("human-readable output", () => {
  test("list, add, rename, move, remove and default", async () => {
    const place = await withTickets();
    expect((await run(["status", "list"], place)).stdout).toMatchInlineSnapshot(`
      "Backlog      backlog    fixed
      Todo         unstarted  starting
      In progress  started
      Done         complete
      Won't do     complete
      "
    `);
    expect((await run(["status", "add", "Review", "--category", "started"], place)).stdout).toBe(
      "added status Review (started)\n",
    );
    expect((await run(["status", "rename", "REVIEW", "QA"], place)).stdout).toBe(
      "renamed the status to QA (started)\n",
    );
    expect(
      (await run(["status", "move", "QA", "--before", "Done"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "Backlog      backlog    fixed
      Todo         unstarted  starting
      In progress  started
      QA           started
      Done         complete
      Won't do     complete
      "
    `);
    expect((await run(["status", "default", "QA"], place)).stdout).toBe(
      "new tickets start in QA\n",
    );
    expect(
      (await run(["status", "remove", "In progress", "--move-to", "QA"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "removed status In progress
      2 tickets moved to QA: 1, 3
      "
    `);
    expect((await run(["status", "remove", "Done"], place)).stdout).toMatchInlineSnapshot(`
      "removed status Done
      1 ticket moved to Backlog: 2
      "
    `);
    expect((await run(["status", "remove", "Won't do"], place)).stdout).toBe(
      "removed status Won't do\nno ticket was moved\n",
    );
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const LINES = [
  ["status", "list"],
  ["status", "add", "Review", "--category", "started"],
  ["status", "rename", "Done", "Finished"],
  ["status", "move", "Done", "--before", "Todo"],
  ["status", "remove", "Done"],
  ["status", "default", "Done"],
];

const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  LINES.map((line) => ({
    name: `${line.slice(0, 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const ERROR_ROWS: readonly Row[] = [
  { name: "list: an argument", argv: () => ["status", "list", "Todo"], code: "usage" },
  { name: "list: unknown flag", argv: () => ["status", "list", "--all"], code: "usage" },
  {
    name: "add: missing name",
    argv: () => ["status", "add", "--category", "started"],
    code: "usage",
  },
  {
    name: "add: missing --category",
    argv: () => ["status", "add", "Review"],
    code: "usage",
    flag: "--category",
  },
  {
    name: "add: --category with no value",
    argv: () => ["status", "add", "Review", "--category"],
    code: "usage",
    flag: "--category",
  },
  {
    name: "add: --category given twice",
    argv: () => ["status", "add", "Review", "--category", "started", "--category", "complete"],
    code: "usage",
    flag: "--category",
  },
  {
    name: "add: extra argument",
    argv: () => ["status", "add", "Review", "Next", "--category", "started"],
    code: "usage",
  },
  { name: "rename: missing new name", argv: () => ["status", "rename", "Done"], code: "usage" },
  {
    name: "rename: extra argument",
    argv: () => ["status", "rename", "Done", "A", "B"],
    code: "usage",
  },
  { name: "move: missing name", argv: () => ["status", "move", "--before", "Todo"], code: "usage" },
  { name: "move: no place", argv: () => ["status", "move", "Done"], code: "usage" },
  {
    name: "move: no place with no project",
    argv: () => ["status", "move", "Done"],
    code: "usage",
    place: "none",
  },
  {
    name: "move: --before and --after",
    argv: () => ["status", "move", "Done", "--before", "Todo", "--after", "Todo"],
    code: "usage",
  },
  {
    name: "move: --after given twice",
    argv: () => ["status", "move", "Done", "--after", "Todo", "--after", "Todo"],
    code: "usage",
    flag: "--after",
  },
  {
    name: "move: --top is not a status place",
    argv: () => ["status", "move", "Done", "--top"],
    code: "usage",
    flag: "--top",
  },
  { name: "remove: missing name", argv: () => ["status", "remove"], code: "usage" },
  {
    name: "remove: --move-to with no value",
    argv: () => ["status", "remove", "Done", "--move-to"],
    code: "usage",
    flag: "--move-to",
  },
  {
    name: "remove: --move-to given twice",
    argv: () => ["status", "remove", "Done", "--move-to", "Todo", "--move-to", "Todo"],
    code: "usage",
    flag: "--move-to",
  },
  { name: "default: missing name", argv: () => ["status", "default"], code: "usage" },
  {
    name: "default: extra argument",
    argv: () => ["status", "default", "Done", "Todo"],
    code: "usage",
  },

  ...each("no project", "no-project", "none"),

  {
    name: "rename: no such status",
    argv: () => ["status", "rename", "Nope", "Next"],
    code: "not-found",
  },
  {
    name: "move: no such status",
    argv: () => ["status", "move", "Nope", "--before", "Todo"],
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
    name: "add: blank name",
    argv: () => ["status", "add", " ", "--category", "started"],
    code: "validation",
    rule: "status-name",
  },
  {
    name: "add: control character in the name",
    argv: () => ["status", "add", "a\x1b[2J", "--category", "started"],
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
    argv: () => ["status", "remove", "Todo"],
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
    argv: () => ["status", "add", "todo", "--category", "started"],
    code: "name-taken",
  },
  {
    name: "rename: to a name in use",
    argv: () => ["status", "rename", "Done", "BACKLOG"],
    code: "name-taken",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let before: unknown;

  beforeAll(async () => {
    project = await withTickets();
    before = ok(await run(["status", "list", "--json"], project));
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place]);
  });

  test("leave the statuses and tickets as they were", async () => {
    expect(ok(await run(["status", "list", "--json"], project))).toEqual(before);
    const tickets = ok(await run(["ticket", "list", "--json"], project)) as { status: string }[];
    expect(tickets.map((t) => t.status)).toEqual(["In progress", "Done", "In progress"]);
  });
});

describe("status names", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await withTickets();
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      for (const argv of [
        ["status", "add", "ZZMARKER", "--category", "started"],
        ["status", "add", "ZZMARKER", "--category", "ZZMARKER"],
        ["status", "rename", "ZZMARKER", "ZZMARKER-next"],
        ["status", "move", "ZZMARKER-next", "--before", "ZZMARKER-none"],
        ["status", "move", "ZZMARKER-next", "--after", "Todo"],
        ["status", "default", "ZZMARKER-next"],
        ["status", "default", "Todo"],
        ["ticket", "update", "1", "--status", "ZZMARKER-next"],
        ["status", "remove", "ZZMARKER-next", "--move-to", "ZZMARKER-none"],
        ["status", "remove", "ZZMARKER-next", "--move-to", "Done"],
        ["status", "list"],
      ]) {
        await run([...argv, ...extra], place);
      }
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"status remove"');
    expect(logged).not.toContain("ZZMARKER");
  });
});
