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
} from "./project-calls.ts";

interface Ticket {
  readonly id: number;
  readonly tags: readonly string[];
  readonly etag: string;
}

async function tickets(place: Place): Promise<Ticket[]> {
  return ok(await run(["ticket", "list", "--json"], place)) as Ticket[];
}

async function tagsById(place: Place): Promise<Record<number, readonly string[]>> {
  return Object.fromEntries((await tickets(place)).map((t) => [t.id, t.tags]));
}

/** Tickets 1 and 3 tagged cli, 2 tagged tui, 3 docs too. */
async function tagged(): Promise<Place> {
  const place = await newProject();
  for (const tags of [["cli"], ["tui"], ["CLI", "docs"]]) {
    const flags = tags.flatMap((tag) => ["--tag", tag]);
    ok(await run(["ticket", "create", "--title", "T", ...flags, "--json"], place));
  }
  return place;
}

describe("the JSON contract", () => {
  test("list returns every tag with its ticket count, sorted by name", async () => {
    const place = await tagged();
    expect(ok(await run(["tag", "list", "--json"], place))).toMatchInlineSnapshot(`
      [
        {
          "name": "cli",
          "tickets": 2,
        },
        {
          "name": "docs",
          "tickets": 1,
        },
        {
          "name": "tui",
          "tickets": 1,
        },
      ]
    `);
    expect(ok(await run(["tag", "list", "--json"], await newProject()))).toEqual([]);
  });

  test("rename cli tools gives every ticket tagged cli the tag tools instead", async () => {
    const place = await tagged();
    const before = await tickets(place);
    const rename = ok(await run(["tag", "rename", "CLI", "tools", "--json"], place));
    expect(rename).toMatchInlineSnapshot(`
      {
        "changedTicketIds": [
          1,
          3,
        ],
        "previousName": "cli",
        "tag": {
          "name": "tools",
          "tickets": 2,
        },
      }
    `);
    expect(await tagsById(place)).toEqual({ 1: ["tools"], 2: ["tui"], 3: ["docs", "tools"] });
    const after = await tickets(place);
    expect(after.map((t, n) => t.etag !== before[n]?.etag)).toEqual([true, false, true]);
    expect(ok(await run(["ticket", "list", "--tag", "cli", "--json"], place))).toEqual([]);
  });

  test("delete cli takes the tag off every ticket that has it", async () => {
    const place = await tagged();
    const deletion = ok(await run(["tag", "delete", "cli", "--json"], place));
    expect(deletion).toMatchInlineSnapshot(`
      {
        "changedTicketIds": [
          1,
          3,
        ],
        "deleted": {
          "name": "cli",
          "tickets": 2,
        },
      }
    `);
    expect(await tagsById(place)).toEqual({ 1: [], 2: ["tui"], 3: ["docs"] });
    const names = (ok(await run(["tag", "list", "--json"], place)) as { name: string }[]).map(
      (t) => t.name,
    );
    expect(names).toEqual(["docs", "tui"]);
  });
});

describe("human-readable output", () => {
  test("list, rename and delete", async () => {
    const place = await tagged();
    expect((await run(["tag", "list"], place)).stdout).toMatchInlineSnapshot(`
      "cli   2 tickets
      docs  1 ticket
      tui   1 ticket
      "
    `);
    expect((await run(["tag", "rename", "CLI", "tools"], place)).stdout).toMatchInlineSnapshot(`
      "renamed tag cli to tools
      2 tickets changed: 1, 3
      "
    `);
    expect((await run(["tag", "rename", "TOOLS", "tools"], place)).stdout).toMatchInlineSnapshot(`
      "tag tools already has that name: no change
      "
    `);
    expect((await run(["tag", "rename", "tools", "Tools"], place)).stdout).toMatchInlineSnapshot(`
      "renamed tag tools to Tools
      2 tickets changed: 1, 3
      "
    `);
    expect((await run(["tag", "delete", "TUI"], place)).stdout).toMatchInlineSnapshot(`
      "deleted tag tui
      1 ticket changed: 2
      "
    `);
    expect((await run(["tag", "list"], await newProject())).stdout).toBe("no tags\n");
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const LINES = [
  ["tag", "list"],
  ["tag", "rename", "cli", "tools"],
  ["tag", "delete", "cli"],
];

const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  LINES.map((line) => ({
    name: `${line.slice(0, 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const ERROR_ROWS: readonly Row[] = [
  { name: "list: an argument", argv: () => ["tag", "list", "cli"], code: "usage" },
  { name: "list: unknown flag", argv: () => ["tag", "list", "--all"], code: "usage" },
  { name: "rename: missing name", argv: () => ["tag", "rename"], code: "usage" },
  { name: "rename: missing new name", argv: () => ["tag", "rename", "cli"], code: "usage" },
  {
    name: "rename: extra argument",
    argv: () => ["tag", "rename", "cli", "a", "b"],
    code: "usage",
  },
  { name: "delete: missing name", argv: () => ["tag", "delete"], code: "usage" },
  { name: "delete: extra argument", argv: () => ["tag", "delete", "cli", "tui"], code: "usage" },
  { name: "delete: unknown flag", argv: () => ["tag", "delete", "cli", "--force"], code: "usage" },
  { name: "the group alone", argv: () => ["tag"], code: "usage" },

  ...each("no project", "no-project", "none"),

  { name: "rename: no such tag", argv: () => ["tag", "rename", "nope", "x"], code: "not-found" },
  { name: "delete: no such tag", argv: () => ["tag", "delete", "nope"], code: "not-found" },

  {
    name: "rename: to a blank name",
    argv: () => ["tag", "rename", "cli", " "],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "rename: to a name with a newline",
    argv: () => ["tag", "rename", "cli", "a\nb"],
    code: "validation",
    rule: "tag-name",
  },

  {
    name: "rename: to a name in use, in another case",
    argv: () => ["tag", "rename", "cli", "TUI"],
    code: "name-taken",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let before: Ticket[];

  beforeAll(async () => {
    project = await tagged();
    before = await tickets(project);
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place]);
  });

  test("leave the tags and tickets as they were", async () => {
    expect(await tickets(project)).toEqual(before);
  });
});

describe("tag names", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await tagged();
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      for (const argv of [
        ["tag", "rename", "cli", "ZZMARKER"],
        ["tag", "rename", "ZZMARKER", "tui"],
        ["tag", "rename", "ZZMARKER-none", "x"],
        ["tag", "rename", "ZZMARKER", "ZZMARKER\x07"],
        ["tag", "list"],
        ["tag", "rename", "ZZMARKER", "cli"],
        ["tag", "delete", "ZZMARKER-none"],
      ]) {
        await run([...argv, ...extra], place);
      }
    }
    ok(await run(["tag", "rename", "cli", "ZZMARKER", "--json"], place));
    ok(await run(["tag", "delete", "ZZMARKER", "--json"], place));
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"tag rename"');
    expect(logged).not.toContain("ZZMARKER");
  });

  test("a bad new name never reaches an error message", async () => {
    const place = await tagged();
    for (const json of [[], ["--json"]]) {
      const result = await run(["tag", "rename", "cli", "ZZMARKER\x07", ...json], place);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).not.toContain("ZZMARKER");
    }
  });
});
