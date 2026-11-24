import { beforeAll, describe, expect, test } from "bun:test";
import {
  databaseOf,
  type ErrorRow,
  expectErrorRow,
  expectOutcome,
  loggedText,
  newerSchemaProject,
  newProject,
  noProject,
  ok,
  type Place,
  run,
} from "./project-calls.ts";

interface Folder {
  readonly id: number;
  readonly name: string;
  readonly path: string;
  readonly pages: number;
}

async function paths(place: Place): Promise<string[]> {
  return (ok(await run(["folder", "list", "--json"], place)) as Folder[]).map((f) => f.path);
}

/** guides, guides/notes, guides/setup and notes; Install in guides, Setup in guides/setup. */
async function folders(): Promise<Place> {
  const place = await newProject();
  for (const path of ["guides/setup", "guides/notes", "notes"]) {
    ok(await run(["folder", "create", path, "--json"], place));
  }
  ok(await run(["page", "create", "Install", "--folder", "guides", "--json"], place));
  ok(await run(["page", "create", "Setup", "--folder", "guides/setup", "--json"], place));
  ok(await run(["page", "create", "Home", "--json"], place));
  return place;
}

describe("the JSON contract", () => {
  test("create, list, rename, move and delete", async () => {
    const place = await newProject();
    const created = ok(await run(["folder", "create", "guides/setup", "--json"], place));
    expect(created).toMatchInlineSnapshot(`
      {
        "id": 2,
        "name": "setup",
        "pages": 0,
        "path": "guides/setup",
      }
    `);
    expect(ok(await run(["folder", "create", "Guides/usage", "--json"], place))).toMatchObject({
      path: "guides/usage",
    });
    ok(await run(["page", "create", "Install", "--folder", "guides", "--json"], place));
    expect(ok(await run(["folder", "list", "--json"], place))).toMatchInlineSnapshot(`
      [
        {
          "id": 1,
          "name": "guides",
          "pages": 1,
          "path": "guides",
        },
        {
          "id": 2,
          "name": "setup",
          "pages": 0,
          "path": "guides/setup",
        },
        {
          "id": 3,
          "name": "usage",
          "pages": 0,
          "path": "guides/usage",
        },
      ]
    `);

    const renamed = ok(await run(["folder", "rename", "GUIDES/setup", "install", "--json"], place));
    expect(renamed).toMatchInlineSnapshot(`
      {
        "id": 2,
        "name": "install",
        "pages": 0,
        "path": "guides/install",
      }
    `);

    const moved = ok(
      await run(["folder", "move", "guides/install", "--folder", "", "--json"], place),
    );
    expect(moved).toMatchInlineSnapshot(`
      {
        "id": 2,
        "name": "install",
        "pages": 0,
        "path": "install",
      }
    `);
    const back = ok(
      await run(["folder", "move", "install", "--folder", "guides/usage", "--json"], place),
    );
    expect(back).toMatchObject({ id: 2, path: "guides/usage/install" });

    expect(ok(await run(["folder", "delete", "Guides", "--json"], place))).toMatchInlineSnapshot(`
      {
        "deleted": {
          "id": 1,
          "name": "guides",
          "pages": 1,
          "path": "guides",
        },
        "folders": [
          "guides/usage",
          "guides/usage/install",
        ],
        "pages": [
          "Install",
        ],
      }
    `);
    expect(ok(await run(["folder", "list", "--json"], place))).toEqual([]);
    expect(ok(await run(["page", "list", "--json"], place))).toEqual([]);
  });

  test("create makes each missing folder of the path", async () => {
    const place = await newProject();
    ok(await run(["folder", "create", "a", "--json"], place));
    expect(ok(await run(["folder", "create", "A/b/c", "--json"], place))).toMatchObject({
      name: "c",
      path: "a/b/c",
    });
    expect(await paths(place)).toEqual(["a", "a/b", "a/b/c"]);
  });

  test("a move keeps the pages' etags and times, and takes the folders below along", async () => {
    const place = await folders();
    const before = ok(await run(["page", "list", "--json"], place)) as { etag: string }[];
    ok(await run(["folder", "move", "guides", "--folder", "notes", "--json"], place));
    expect(await paths(place)).toEqual([
      "notes",
      "notes/guides",
      "notes/guides/notes",
      "notes/guides/setup",
    ]);
    const after = ok(await run(["page", "list", "--json"], place)) as { etag: string }[];
    expect(after.map((p) => p.etag)).toEqual(before.map((p) => p.etag));
    expect(after).toMatchObject([
      { name: "Setup", folder: "notes/guides/setup" },
      { name: "Install", folder: "notes/guides" },
      { name: "Home", folder: null },
    ]);
  });

  test("a rename to the same name, or a move to the same folder, changes nothing", async () => {
    const place = await folders();
    const list = await paths(place);
    expect(ok(await run(["folder", "rename", "notes", "notes", "--json"], place))).toMatchObject({
      path: "notes",
    });
    expect(
      ok(await run(["folder", "move", "guides/setup", "--folder", "GUIDES", "--json"], place)),
    ).toMatchObject({ path: "guides/setup" });
    expect(await paths(place)).toEqual(list);
  });
});

describe("human-readable output", () => {
  test("list, create, rename, move and delete", async () => {
    const place = await folders();
    expect((await run(["folder", "list"], place)).stdout).toMatchInlineSnapshot(`
      "guides        1 page
      guides/notes  0 pages
      guides/setup  1 page
      notes         0 pages
      "
    `);
    expect(
      (await run(["folder", "create", "guides/setup/linux"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created folder guides/setup/linux
      "
    `);
    expect(
      (await run(["folder", "rename", "notes", "Archive"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed the folder to Archive
      "
    `);
    expect(
      (await run(["folder", "move", "guides/notes", "--folder", "archive"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved the folder: its path is Archive/notes
      "
    `);
    expect(
      (await run(["folder", "move", "archive/notes", "--folder", ""], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved the folder: its path is notes
      "
    `);
    expect((await run(["folder", "delete", "guides"], place)).stdout).toMatchInlineSnapshot(`
      "deleted folder guides
      2 folders went with it: guides/setup, guides/setup/linux
      2 pages went with it: Setup, Install
      "
    `);
    expect((await run(["folder", "delete", "notes"], place)).stdout).toMatchInlineSnapshot(`
      "deleted folder notes
      no folder went with it
      no page went with it
      "
    `);
    expect((await run(["folder", "delete", "archive"], place)).stdout).toMatchInlineSnapshot(`
      "deleted folder Archive
      no folder went with it
      no page went with it
      "
    `);
    expect((await run(["folder", "list"], place)).stdout).toBe("no folders\n");
  });

  // The name rule refuses control characters, so the escape is written to the database directly.
  test("a folder name holding an escape sequence prints with no ESC byte", async () => {
    const place = await folders();
    const name = "Evil\x1b]52;c;SGVsbG8=\x07 folder";
    const db = databaseOf(place.home);
    db.run("UPDATE folder SET name = ? WHERE name = 'notes' AND parent_id IS NULL", [name]);
    db.close();
    for (const argv of [
      ["folder", "list"],
      ["folder", "move", name, "--folder", "guides"],
    ]) {
      const result = await run(argv, place);
      expect(result.stdout).toContain("Evil folder");
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    const json = await run(["folder", "list", "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("Evil\\u001b]52;c;SGVsbG8=\\u0007 folder");
    expect(ok(json)).toContainEqual({ id: 4, name, path: `guides/${name}`, pages: 0 });
    const deleted = await run(["folder", "delete", `guides/${name}`], place);
    expect(deleted.stdout).toBe(
      "deleted folder guides/Evil folder\nno folder went with it\nno page went with it\n",
    );
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const LINES = [
  ["folder", "list"],
  ["folder", "create", "new"],
  ["folder", "rename", "notes", "other"],
  ["folder", "move", "notes", "--folder", "guides"],
  ["folder", "delete", "notes"],
];

const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  LINES.map((line) => ({
    name: `${line.slice(0, 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const badName = (command: string, argv: (name: string) => string[]): Row[] =>
  [
    ["a bar", "a|b"],
    ["a bracket", "a[b"],
    ["a leading #", "#b"],
    ["a blank name", " "],
    ["an empty name", ""],
    ["a control character", "a\x07"],
    ["81 characters", "x".repeat(81)],
  ].map(([what = "", name = ""]) => ({
    name: `${command}: ${what}`,
    argv: () => argv(name),
    code: "validation",
    rule: "folder-name",
  }));

const ERROR_ROWS: readonly Row[] = [
  { name: "the group alone", argv: () => ["folder"], code: "usage" },
  { name: "list: an argument", argv: () => ["folder", "list", "guides"], code: "usage" },
  { name: "list: unknown flag", argv: () => ["folder", "list", "--folder", ""], code: "usage" },
  { name: "create: missing path", argv: () => ["folder", "create"], code: "usage" },
  { name: "create: extra argument", argv: () => ["folder", "create", "a", "b"], code: "usage" },
  {
    name: "create: unknown flag",
    argv: () => ["folder", "create", "a", "--folder", ""],
    code: "usage",
  },
  { name: "rename: missing new name", argv: () => ["folder", "rename", "notes"], code: "usage" },
  {
    name: "rename: extra argument",
    argv: () => ["folder", "rename", "notes", "a", "b"],
    code: "usage",
  },
  {
    name: "move: missing --folder",
    argv: () => ["folder", "move", "notes"],
    code: "usage",
    flag: "--folder",
  },
  { name: "move: missing path", argv: () => ["folder", "move", "--folder", ""], code: "usage" },
  {
    name: "move: --folder given twice",
    argv: () => ["folder", "move", "notes", "--folder", "", "--folder", "guides"],
    code: "usage",
    flag: "--folder",
  },
  { name: "delete: missing path", argv: () => ["folder", "delete"], code: "usage" },
  {
    name: "delete: extra argument",
    argv: () => ["folder", "delete", "notes", "guides"],
    code: "usage",
  },

  ...each("no project", "no-project", "none"),

  {
    name: "rename: no such folder",
    argv: () => ["folder", "rename", "nope", "x"],
    code: "not-found",
  },
  {
    name: "rename: the top level",
    argv: () => ["folder", "rename", "", "x"],
    code: "not-found",
  },
  {
    name: "move: no such folder",
    argv: () => ["folder", "move", "guides/nope", "--folder", ""],
    code: "not-found",
  },
  { name: "delete: no such folder", argv: () => ["folder", "delete", "nope"], code: "not-found" },
  { name: "delete: the top level", argv: () => ["folder", "delete", ""], code: "not-found" },
  {
    name: "delete: a path no folder could have",
    argv: () => ["folder", "delete", "guides//setup"],
    code: "not-found",
  },

  ...badName("create", (name) => ["folder", "create", name]),
  ...badName("create, below a folder", (name) => ["folder", "create", `guides/${name}`]),
  ...badName("rename", (name) => ["folder", "rename", "notes", name]),
  {
    name: "create: an empty name inside the path",
    argv: () => ["folder", "create", "guides//setup"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "create: a trailing slash",
    argv: () => ["folder", "create", "guides/"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "create: a bad path with no project",
    argv: () => ["folder", "create", "a//b"],
    code: "validation",
    rule: "folder-name",
    place: "none",
  },
  {
    name: "rename: a new name with a slash",
    argv: () => ["folder", "rename", "notes", "a/b"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "rename: a bad new name with no project",
    argv: () => ["folder", "rename", "notes", "a/b"],
    code: "validation",
    rule: "folder-name",
    place: "none",
  },
  {
    name: "move: --folder that does not exist",
    argv: () => ["folder", "move", "notes", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "move: into itself",
    argv: () => ["folder", "move", "guides", "--folder", "Guides"],
    code: "validation",
    rule: "folder-cycle",
  },
  {
    name: "move: below itself",
    argv: () => ["folder", "move", "guides", "--folder", "guides/setup"],
    code: "validation",
    rule: "folder-cycle",
  },

  {
    name: "create: a path that exists",
    argv: () => ["folder", "create", "notes"],
    code: "name-taken",
  },
  {
    name: "create: a path that exists, in another case",
    argv: () => ["folder", "create", "GUIDES/Setup"],
    code: "name-taken",
  },
  {
    name: "rename: to a sibling's name",
    argv: () => ["folder", "rename", "guides/setup", "NOTES"],
    code: "name-taken",
  },
  {
    name: "move: into a folder that holds one of the same name",
    argv: () => ["folder", "move", "notes", "--folder", "guides"],
    code: "name-taken",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let before: { folders: unknown; pages: unknown };

  const state = async (place: Place) => ({
    folders: ok(await run(["folder", "list", "--json"], place)),
    pages: ok(await run(["page", "list", "--json"], place)),
  });

  beforeAll(async () => {
    project = await folders();
    before = await state(project);
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place]);
  });

  test("leave the folders and pages as they were", async () => {
    expect(await state(project)).toEqual(before);
  });
});

describe("folder names", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await folders();
    const start = await paths(place);
    // Each round leaves the folders as it found them.
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      for (const [argv, code] of [
        [["folder", "create", "ZZMARKER/inner"], null],
        [["folder", "create", "zzmarker/INNER"], "name-taken"],
        [["folder", "create", "ZZMARKER//bad"], "validation"],
        [["folder", "list"], null],
        [["folder", "rename", "zzmarker/INNER", "ZZMARKER-renamed"], null],
        [["folder", "rename", "ZZMARKER", "ZZMARKER/bad"], "validation"],
        [["folder", "rename", "ZZMARKER/ZZMARKER-renamed", "notes"], null],
        [["folder", "rename", "ZZMARKER/notes", "ZZMARKER-renamed"], null],
        [["folder", "rename", "ZZMARKER", "Notes"], "name-taken"],
        [["folder", "rename", "ZZMARKER-none", "x"], "not-found"],
        [["folder", "move", "ZZMARKER/ZZMARKER-renamed", "--folder", ""], null],
        [["folder", "move", "ZZMARKER", "--folder", "ZZMARKER-renamed"], null],
        [["folder", "move", "ZZMARKER-renamed", "--folder", "ZZMARKER-none"], "validation"],
        [
          ["folder", "move", "ZZMARKER-renamed", "--folder", "zzmarker-RENAMED/ZZMARKER"],
          "validation",
        ],
        [["folder", "move", "ZZMARKER-none", "--folder", ""], "not-found"],
        [["folder", "create", "ZZMARKER"], null],
        [["folder", "move", "ZZMARKER-renamed/ZZMARKER", "--folder", ""], "name-taken"],
        [["page", "create", "ZZMARKER page", "--folder", "ZZMARKER", "--body", "-"], null],
        [["folder", "delete", "ZZMARKER-none"], "not-found"],
        [["folder", "delete", "ZZMARKER"], null],
        [["folder", "delete", "ZZMARKER-renamed"], null],
      ] as const) {
        await expectOutcome([...argv, ...extra], code, place, "ZZMARKER body");
      }
      expect(await paths(place)).toEqual(start);
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"folder move"');
    expect(logged).toContain('"command":"folder delete"');
    expect(logged.toLowerCase()).not.toContain("zzmarker");
  });
});
