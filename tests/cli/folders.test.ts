import { beforeAll, describe, expect, test } from "bun:test";
import {
  databaseOf,
  type ErrorRow,
  expectErrorRow,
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
  return (ok(await run(["page-folder", "list", "--json"], place)) as Folder[]).map((f) => f.path);
}

/** guides, guides/notes, guides/setup and notes; Install in guides, Setup in guides/setup. */
async function folders(): Promise<Place> {
  const place = await newProject();
  for (const path of ["guides/setup", "guides/notes", "notes"]) {
    ok(await run(["page-folder", "create", path, "--json"], place));
  }
  ok(await run(["page", "create", "Install", "--folder", "guides", "--json"], place));
  ok(await run(["page", "create", "Setup", "--folder", "guides/setup", "--json"], place));
  ok(await run(["page", "create", "Home", "--json"], place));
  return place;
}

describe("the JSON contract", () => {
  test("create, list, rename, move and delete", async () => {
    const place = await newProject();
    const created = ok(await run(["page-folder", "create", "guides/setup", "--json"], place));
    expect(created).toEqual({
      id: 2,
      name: "setup",
      pages: 0,
      path: "guides/setup",
      archived: false,
    });
    expect(ok(await run(["page-folder", "create", "Guides/usage", "--json"], place))).toMatchObject(
      {
        path: "guides/usage",
      },
    );
    ok(await run(["page", "create", "Install", "--folder", "guides", "--json"], place));
    expect(ok(await run(["page-folder", "list", "--json"], place))).toMatchObject([
      { id: 1, path: "guides", pages: 1 },
      { id: 2, path: "guides/setup", pages: 0 },
      { id: 3, path: "guides/usage", pages: 0 },
    ]);

    const renamed = ok(await run(["page-folder", "rename", "2", "install", "--json"], place));
    expect(renamed).toMatchObject({ id: 2, name: "install", path: "guides/install" });

    const moved = ok(await run(["page-folder", "move", "2", "--folder", "", "--json"], place));
    expect(moved).toMatchObject({ id: 2, name: "install", path: "install" });
    const back = ok(
      await run(["page-folder", "move", "2", "--folder", "guides/usage", "--json"], place),
    );
    expect(back).toMatchObject({ id: 2, path: "guides/usage/install" });

    expect(ok(await run(["page-folder", "delete", "1", "--json"], place))).toMatchObject({
      deleted: { id: 1, path: "guides", pages: 1 },
      folders: ["guides/usage", "guides/usage/install"],
      pages: ["Install"],
    });
    expect(ok(await run(["page-folder", "list", "--json"], place))).toEqual([]);
    expect(ok(await run(["page", "list", "--json"], place))).toEqual([]);
  });

  test("create makes each missing folder of the path", async () => {
    const place = await newProject();
    ok(await run(["page-folder", "create", "a", "--json"], place));
    expect(ok(await run(["page-folder", "create", "A/b/c", "--json"], place))).toMatchObject({
      name: "c",
      path: "a/b/c",
    });
    expect(await paths(place)).toEqual(["a", "a/b", "a/b/c"]);
  });

  test("a move keeps the pages' etags and times, and takes the folders below along", async () => {
    const place = await folders();
    const before = ok(await run(["page", "list", "--json"], place)) as { etag: string }[];
    ok(await run(["page-folder", "move", "1", "--folder", "notes", "--json"], place));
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
    expect(ok(await run(["page-folder", "rename", "4", "notes", "--json"], place))).toMatchObject({
      path: "notes",
    });
    expect(
      ok(await run(["page-folder", "move", "2", "--folder", "GUIDES", "--json"], place)),
    ).toMatchObject({ path: "guides/setup" });
    expect(await paths(place)).toEqual(list);
  });
});

describe("human-readable output", () => {
  test("list, create, rename, move and delete", async () => {
    const place = await folders();
    expect((await run(["page-folder", "list"], place)).stdout).toMatchInlineSnapshot(`
      "1  guides        1 page
      3  guides/notes  0 pages
      2  guides/setup  1 page
      4  notes         0 pages
      "
    `);
    expect(
      (await run(["page-folder", "create", "guides/setup/linux"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created folder 5: guides/setup/linux
      "
    `);
    expect(
      (await run(["page-folder", "rename", "4", "Archive"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed the folder to Archive
      "
    `);
    expect(
      (await run(["page-folder", "move", "3", "--folder", "archive"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved the folder: its path is Archive/notes
      "
    `);
    expect(
      (await run(["page-folder", "move", "3", "--folder", ""], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved the folder: its path is notes
      "
    `);
    expect((await run(["page-folder", "delete", "1"], place)).stdout).toMatchInlineSnapshot(`
      "deleted folder guides
      2 folders went with it: guides/setup, guides/setup/linux
      2 pages went with it: Setup, Install
      "
    `);
    expect((await run(["page-folder", "delete", "3"], place)).stdout).toMatchInlineSnapshot(`
      "deleted folder notes
      no folder went with it
      no page went with it
      "
    `);
    expect((await run(["page-folder", "delete", "4"], place)).stdout).toMatchInlineSnapshot(`
      "deleted folder Archive
      no folder went with it
      no page went with it
      "
    `);
    expect((await run(["page-folder", "list"], place)).stdout).toBe("no folders\n");
  });

  // The name rule refuses control characters, so the escape is written to the database directly.
  test("a folder name holding an escape sequence prints with no ESC byte", async () => {
    const place = await folders();
    const name = "Evil\x1b]52;c;SGVsbG8=\x07 folder";
    const db = databaseOf(place.home);
    db.run("UPDATE folder SET name = ? WHERE name = 'notes' AND parent_id IS NULL", [name]);
    db.close();
    for (const argv of [
      ["page-folder", "list"],
      ["page-folder", "move", "4", "--folder", "guides"],
    ]) {
      const result = await run(argv, place);
      expect(result.stdout).toContain("Evil folder");
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    const json = await run(["page-folder", "list", "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("Evil\\u001b]52;c;SGVsbG8=\\u0007 folder");
    expect(ok(json)).toContainEqual({
      id: 4,
      name,
      path: `guides/${name}`,
      pages: 0,
      archived: false,
    });
    const deleted = await run(["page-folder", "delete", "4"], place);
    expect(deleted.stdout).toBe(
      "deleted folder guides/Evil folder\nno folder went with it\nno page went with it\n",
    );
  });
});

type Row = ErrorRow<"none">;

const ERROR_ROWS: readonly Row[] = [
  {
    name: "rename: no such folder",
    argv: () => ["page-folder", "rename", "9", "x"],
    code: "not-found",
  },
  {
    name: "move: no such folder",
    argv: () => ["page-folder", "move", "9", "--folder", ""],
    code: "not-found",
  },
  { name: "delete: no such folder", argv: () => ["page-folder", "delete", "9"], code: "not-found" },
  ...(["rename", "move", "delete"] as const).flatMap((command): Row[] => {
    const tail = { rename: ["x"], move: ["--folder", ""], delete: [] }[command];
    const argv = (id: string) => ["page-folder", command, id, ...tail];
    return [
      { name: `${command}: a path`, argv: () => argv("notes"), code: "usage", argument: "id" },
      { name: `${command}: the top level`, argv: () => argv(""), code: "usage", argument: "id" },
      {
        name: `${command}: a path with no project`,
        argv: () => argv("notes"),
        code: "usage",
        argument: "id",
        place: "none",
      },
    ];
  }),

  {
    name: "create: a bad name",
    argv: () => ["page-folder", "create", "a|b"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "create: a bad name below a folder",
    argv: () => ["page-folder", "create", "guides/#b"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "create: an empty name inside the path",
    argv: () => ["page-folder", "create", "guides//setup"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "create: a trailing slash",
    argv: () => ["page-folder", "create", "guides/"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "create: a bad path with no project",
    argv: () => ["page-folder", "create", "a//b"],
    code: "validation",
    rule: "folder-name",
    place: "none",
  },
  {
    name: "rename: a bad new name",
    argv: () => ["page-folder", "rename", "4", "a[b"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "rename: a new name with a slash",
    argv: () => ["page-folder", "rename", "4", "a/b"],
    code: "validation",
    rule: "folder-name",
  },
  {
    name: "rename: a bad new name with no project",
    argv: () => ["page-folder", "rename", "4", "a/b"],
    code: "validation",
    rule: "folder-name",
    place: "none",
  },
  {
    name: "move: --folder that does not exist",
    argv: () => ["page-folder", "move", "4", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "move: into itself",
    argv: () => ["page-folder", "move", "1", "--folder", "Guides"],
    code: "validation",
    rule: "folder-cycle",
  },
  {
    name: "move: below itself",
    argv: () => ["page-folder", "move", "1", "--folder", "guides/setup"],
    code: "validation",
    rule: "folder-cycle",
  },

  {
    name: "create: a path that exists",
    argv: () => ["page-folder", "create", "notes"],
    code: "name-taken",
  },
  {
    name: "create: a path that exists, in another case",
    argv: () => ["page-folder", "create", "GUIDES/Setup"],
    code: "name-taken",
  },
  {
    name: "rename: to a sibling's name",
    argv: () => ["page-folder", "rename", "2", "NOTES"],
    code: "name-taken",
  },
  {
    name: "move: into a folder that holds one of the same name",
    argv: () => ["page-folder", "move", "4", "--folder", "guides"],
    code: "name-taken",
  },
];

describe("every error path", () => {
  let project: Place;
  let none: Place;
  let before: { folders: unknown; pages: unknown };

  const state = async (place: Place) => ({
    folders: ok(await run(["page-folder", "list", "--json"], place)),
    pages: ok(await run(["page", "list", "--json"], place)),
  });

  beforeAll(async () => {
    project = await folders();
    before = await state(project);
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project);
  });

  test("leave the folders and pages as they were", async () => {
    expect(await state(project)).toEqual(before);
  });
});
