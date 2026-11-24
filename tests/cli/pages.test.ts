import { beforeAll, describe, expect, test } from "bun:test";
import {
  databaseHash,
  databaseOf,
  type ErrorRow,
  expectErrorRow,
  expectOutcome,
  ISO,
  loggedText,
  newerSchemaProject,
  newProject,
  noProject,
  ok,
  oneDocument,
  type Place,
  run,
  stable,
  stableText,
} from "./project-calls.ts";

interface Page {
  readonly id: number;
  readonly name: string;
  readonly folder: string | null;
  readonly body?: string | null;
  readonly etag: string;
  readonly updated: string;
}

async function showPage(place: Place, name: string): Promise<Page> {
  return ok(await run(["page", "show", name, "--json"], place)) as Page;
}

/** Folders guides and guides/setup; Install in guides, Setup in guides/setup, Home at the top. */
async function pages(): Promise<Place> {
  const place = await newProject();
  ok(await run(["folder", "create", "guides/setup", "--json"], place));
  ok(await run(["page", "create", "Install", "--folder", "guides", "--json"], place));
  ok(await run(["page", "create", "Setup", "--folder", "GUIDES/Setup", "--json"], place));
  ok(await run(["page", "create", "Home", "--body", "-", "--json"], place, "Welcome\n"));
  return place;
}

describe("the JSON contract", () => {
  test("create, show, list, update, rename, move and delete", async () => {
    const place = await newProject();
    ok(await run(["folder", "create", "guides", "--json"], place));
    const created = ok(
      await run(
        ["page", "create", "Install", "--folder", "Guides", "--body", "-", "--json"],
        place,
        "# Install\n\nRun it.\n",
      ),
    ) as Page;
    expect(stable(created)).toMatchInlineSnapshot(`
      {
        "body": 
      "# Install

      Run it.
      "
      ,
        "created": "<time>",
        "etag": "<etag>",
        "folder": "guides",
        "id": 1,
        "name": "Install",
        "updated": "<time>",
      }
    `);
    const empty = ok(await run(["page", "create", "Notes", "--json"], place));
    expect(stable(empty)).toMatchInlineSnapshot(`
      {
        "body": null,
        "created": "<time>",
        "etag": "<etag>",
        "folder": null,
        "id": 2,
        "name": "Notes",
        "updated": "<time>",
      }
    `);

    const shown = await run(["page", "show", "INSTALL", "--json"], place);
    expect(ok(shown)).toEqual(created);
    // The exact line, so field order and encoding are part of the contract too.
    expect(
      shown.stdout.replace(ISO, "<time>").replace(/"etag":"[A-Za-z0-9]{6}"/, '"etag":"<etag>"'),
    ).toMatchInlineSnapshot(`
      "{"id":1,"name":"Install","folder":"guides","body":"# Install\\n\\nRun it.\\n","created":"<time>","updated":"<time>","etag":"<etag>"}
      "
    `);

    expect(stable(ok(await run(["page", "list", "--json"], place)))).toMatchInlineSnapshot(`
      [
        {
          "created": "<time>",
          "etag": "<etag>",
          "folder": "guides",
          "id": 1,
          "name": "Install",
          "updated": "<time>",
        },
        {
          "created": "<time>",
          "etag": "<etag>",
          "folder": null,
          "id": 2,
          "name": "Notes",
          "updated": "<time>",
        },
      ]
    `);

    const updated = ok(
      await run(
        ["page", "update", "install", "--body", "-", "--if-etag", created.etag, "--json"],
        place,
        "# Install\n\nRun it twice.\n",
      ),
    ) as Page;
    expect(stable(updated)).toMatchInlineSnapshot(`
      {
        "body": 
      "# Install

      Run it twice.
      "
      ,
        "created": "<time>",
        "etag": "<etag>",
        "folder": "guides",
        "id": 1,
        "name": "Install",
        "updated": "<time>",
      }
    `);
    expect(updated.etag).not.toBe(created.etag);
    expect(updated.updated > created.updated).toBe(true);

    const renamed = ok(
      await run(["page", "rename", "notes", "Release notes", "--json"], place),
    ) as Page;
    expect(stable(renamed)).toMatchInlineSnapshot(`
      {
        "body": null,
        "created": "<time>",
        "etag": "<etag>",
        "folder": null,
        "id": 2,
        "name": "Release notes",
        "updated": "<time>",
      }
    `);

    const moved = ok(
      await run(["page", "move", "release NOTES", "--folder", "guides", "--json"], place),
    ) as Page;
    expect(stable(moved)).toMatchInlineSnapshot(`
      {
        "body": null,
        "created": "<time>",
        "etag": "<etag>",
        "folder": "guides",
        "id": 2,
        "name": "Release notes",
        "updated": "<time>",
      }
    `);
    expect([moved.etag, moved.updated]).toEqual([renamed.etag, renamed.updated]);

    expect(
      stable(ok(await run(["page", "delete", "Install", "--json"], place))),
    ).toMatchInlineSnapshot(`
      {
        "deleted": {
          "created": "<time>",
          "etag": "<etag>",
          "folder": "guides",
          "id": 1,
          "name": "Install",
          "updated": "<time>",
        },
      }
    `);
    expect(ok(await run(["page", "list", "--json"], place))).toMatchObject([
      { name: "Release notes", folder: "guides" },
    ]);
  });

  test("list is in tree order; --folder keeps that folder and the folders below it", async () => {
    const place = await pages();
    const names = async (...flags: string[]) =>
      (ok(await run(["page", "list", "--json", ...flags], place)) as Page[]).map((p) => [
        p.folder,
        p.name,
      ]);
    expect(await names()).toEqual([
      ["guides/setup", "Setup"],
      ["guides", "Install"],
      [null, "Home"],
    ]);
    expect(await names("--folder", "Guides")).toEqual([
      ["guides/setup", "Setup"],
      ["guides", "Install"],
    ]);
    expect(await names("--folder", "guides/SETUP")).toEqual([["guides/setup", "Setup"]]);
    expect(await names("--folder", "")).toEqual(await names());
    const listed = ok(await run(["page", "list", "--json"], place)) as Page[];
    expect(listed.every((page) => !("body" in page))).toBe(true);
    expect(ok(await run(["page", "list", "--json"], await newProject()))).toEqual([]);
  });

  test('update --body "" empties the page, and a move to "" goes to the top level', async () => {
    const place = await pages();
    const emptied = ok(await run(["page", "update", "Home", "--body", "", "--json"], place));
    expect(emptied).toMatchObject({ name: "Home", body: null });
    const moved = ok(await run(["page", "move", "Setup", "--folder", "", "--json"], place));
    expect(moved).toMatchObject({ name: "Setup", folder: null });
  });

  test("a rename to the same name, or a move to the same folder, changes nothing", async () => {
    const place = await pages();
    const before = await showPage(place, "Install");
    expect(ok(await run(["page", "rename", "install", "Install", "--json"], place))).toEqual(
      before,
    );
    expect(
      ok(await run(["page", "move", "Install", "--folder", "GUIDES", "--json"], place)),
    ).toEqual(before);
    const recased = ok(
      await run(["page", "rename", "Install", "INSTALL", "--json"], place),
    ) as Page;
    expect(recased.name).toBe("INSTALL");
    expect(recased.etag).not.toBe(before.etag);
  });

  test("a 1 MB body on stdin comes back byte for byte from page show --json", async () => {
    const place = await newProject();
    const piece = "﻿line one\r\n\ttab, ünïcödé, 漢字, 🙂\n";
    const body = piece.repeat(Math.ceil(1_048_576 / piece.length)).slice(0, 1_048_576);
    const bytes = new TextEncoder().encode(body);
    ok(await run(["page", "create", "Big", "--body", "-", "--json"], place, bytes));
    const shown = await showPage(place, "big");
    expect(new TextEncoder().encode(shown.body ?? "")).toEqual(bytes);
    const changed = `${body}more\n`;
    ok(await run(["page", "update", "Big", "--body", "-", "--json"], place, changed));
    expect((await showPage(place, "Big")).body).toBe(changed);
  });

  test("update --if-etag with a stale etag fails with conflict and leaves the file as it was", async () => {
    const place = await pages();
    const loaded = await showPage(place, "Home");
    ok(await run(["page", "update", "Home", "--body", "Changed", "--json"], place));
    const before = databaseHash(place.home);
    const stale = await run(
      ["page", "update", "Home", "--body", "-", "--if-etag", loaded.etag, "--json"],
      place,
      "Lost",
    );
    expect([stale.exitCode, stale.stdout]).toEqual([1, ""]);
    expect(oneDocument(stale.stderr)).toMatchObject({
      error: { code: "conflict", details: { ifEtag: loaded.etag } },
    });
    expect(databaseHash(place.home)).toBe(before);
    expect((await showPage(place, "Home")).body).toBe("Changed");
  });
});

describe("human-readable output", () => {
  test("show, list, create, update, rename, move and delete", async () => {
    const place = await pages();
    expect((await run(["page", "show", "home"], place)).stdout).toBe("Welcome\n");
    expect(
      (await run(["page", "update", "Home", "--body", "-"], place, "# Home\n\n- one\n- two"))
        .stdout,
    ).toMatchInlineSnapshot(`
      "wrote the body of page Home
      "
    `);
    expect((await run(["page", "show", "home"], place)).stdout).toMatchInlineSnapshot(`
      "# Home

      - one
      - two
      "
    `);
    expect(
      (await run(["page", "create", "Notes", "--folder", "guides/setup"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created page Notes in guides/setup
      "
    `);
    expect((await run(["page", "create", "Top"], place)).stdout).toMatchInlineSnapshot(`
      "created page Top at the top level
      "
    `);
    expect((await run(["page", "show", "Top"], place)).stdout).toBe("");
    expect(stableText((await run(["page", "list"], place)).stdout)).toMatchInlineSnapshot(`
      "guides/setup  Notes    <time>
      guides/setup  Setup    <time>
      guides        Install  <time>
      -             Home     <time>
      -             Top      <time>
      "
    `);
    expect(
      stableText((await run(["page", "list", "--folder", "guides/setup"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "guides/setup  Notes  <time>
      guides/setup  Setup  <time>
      "
    `);
    expect(
      (await run(["page", "rename", "notes", "Release notes"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed the page to Release notes
      "
    `);
    expect(
      (await run(["page", "move", "Release notes", "--folder", "guides"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved page Release notes to guides
      "
    `);
    expect(
      (await run(["page", "move", "Release notes", "--folder", ""], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved page Release notes to the top level
      "
    `);
    expect((await run(["page", "delete", "release notes"], place)).stdout).toMatchInlineSnapshot(`
      "deleted page Release notes
      "
    `);
    expect((await run(["page", "list"], await newProject())).stdout).toBe("no pages\n");
  });

  // The name rule refuses control characters, so the escape is written to the database directly.
  test("a name and a body holding escape sequences print with no ESC byte", async () => {
    const place = await pages();
    const name = "Evil\x1b]52;c;SGVsbG8=\x07 page";
    const body = "Body\x1b[2J text\n";
    const db = databaseOf(place.home);
    db.run("UPDATE page SET name = ?, body = ? WHERE name = 'Home'", [name, body]);
    db.close();
    for (const argv of [
      ["page", "list"],
      ["page", "update", "evil\x1b]52;c;SGVsbG8=\x07 PAGE", "--body", "-"],
      ["page", "move", name, "--folder", "guides"],
    ]) {
      const result = await run(argv, place, body);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Evil page");
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    const shownText = await run(["page", "show", name], place);
    expect(shownText.stdout).toBe("Body text\n");
    const json = await run(["page", "show", name, "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("Evil\\u001b]52;c;SGVsbG8=\\u0007 page");
    expect(json.stdout).toContain("Body\\u001b[2J text");
    expect(ok(json)).toMatchObject({ name, body });
    const listed = await run(["page", "list", "--json"], place);
    expect(listed.stdout).toContain("Evil\\u001b]52;c;SGVsbG8=\\u0007 page");
    const deleted = await run(["page", "delete", name], place);
    expect(deleted.stdout).toBe("deleted page Evil page\n");
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const LINES = [
  ["page", "list"],
  ["page", "show", "Install"],
  ["page", "create", "New"],
  ["page", "update", "Install", "--body", "x"],
  ["page", "rename", "Install", "Other"],
  ["page", "move", "Install", "--folder", ""],
  ["page", "delete", "Install"],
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
    ["a slash", "a/b"],
    ["a bar", "a|b"],
    ["a bracket", "a[b"],
    ["a closing bracket", "a]b"],
    ["a leading #", "#12"],
    ["a blank name", "  "],
    ["an empty name", ""],
    ["a control character", "a\x1b[2J"],
    ["a newline", "a\nb"],
    ["81 characters", "é".repeat(81)],
  ].map(([what = "", name = ""]) => ({
    name: `${command}: ${what}`,
    argv: () => argv(name),
    code: "validation",
    rule: "page-name",
  }));

const ERROR_ROWS: readonly Row[] = [
  { name: "the group alone", argv: () => ["page"], code: "usage" },
  { name: "list: an argument", argv: () => ["page", "list", "guides"], code: "usage" },
  { name: "list: unknown flag", argv: () => ["page", "list", "--all"], code: "usage" },
  {
    name: "list: --folder with no value",
    argv: () => ["page", "list", "--folder"],
    code: "usage",
    flag: "--folder",
  },
  { name: "show: missing name", argv: () => ["page", "show"], code: "usage" },
  { name: "show: extra argument", argv: () => ["page", "show", "a", "b"], code: "usage" },
  { name: "show: unknown flag", argv: () => ["page", "show", "a", "--body", "-"], code: "usage" },
  { name: "create: missing name", argv: () => ["page", "create"], code: "usage" },
  { name: "create: extra argument", argv: () => ["page", "create", "a", "b"], code: "usage" },
  {
    name: "create: the body given twice",
    argv: () => ["page", "create", "New", "--body", "-", "--body", "-"],
    code: "usage",
    flag: "--body",
  },
  {
    name: "create: --folder given twice",
    argv: () => ["page", "create", "New", "--folder", "guides", "--folder", ""],
    code: "usage",
    flag: "--folder",
  },
  { name: "update: missing --body", argv: () => ["page", "update", "Install"], code: "usage" },
  {
    name: "update: missing --body, with --if-etag",
    argv: (etag) => ["page", "update", "Install", "--if-etag", etag],
    code: "usage",
    flag: "--body",
  },
  { name: "update: missing name", argv: () => ["page", "update", "--body", "x"], code: "usage" },
  {
    name: "update: unknown flag",
    argv: () => ["page", "update", "Install", "--body", "x", "--title", "T"],
    code: "usage",
  },
  {
    name: "update: --if-etag with no value",
    argv: () => ["page", "update", "Install", "--body", "x", "--if-etag"],
    code: "usage",
  },
  { name: "rename: missing new name", argv: () => ["page", "rename", "Install"], code: "usage" },
  {
    name: "rename: extra argument",
    argv: () => ["page", "rename", "Install", "a", "b"],
    code: "usage",
  },
  {
    name: "move: missing --folder",
    argv: () => ["page", "move", "Install"],
    code: "usage",
    flag: "--folder",
  },
  { name: "move: missing name", argv: () => ["page", "move", "--folder", ""], code: "usage" },
  { name: "delete: missing name", argv: () => ["page", "delete"], code: "usage" },
  {
    name: "delete: extra argument",
    argv: () => ["page", "delete", "Install", "Home"],
    code: "usage",
  },

  ...each("no project", "no-project", "none"),

  { name: "show: no such page", argv: () => ["page", "show", "Nope"], code: "not-found" },
  {
    name: "update: no such page",
    argv: () => ["page", "update", "Nope", "--body", "x"],
    code: "not-found",
  },
  {
    name: "rename: no such page",
    argv: () => ["page", "rename", "Nope", "Other"],
    code: "not-found",
  },
  {
    name: "move: no such page",
    argv: () => ["page", "move", "Nope", "--folder", ""],
    code: "not-found",
  },
  { name: "delete: no such page", argv: () => ["page", "delete", "Nope"], code: "not-found" },
  {
    name: "show: a name no page could have",
    argv: () => ["page", "show", "guides/Install"],
    code: "not-found",
  },

  ...badName("create", (name) => ["page", "create", name]),
  ...badName("rename", (name) => ["page", "rename", "Install", name]),
  {
    name: "create: a bad name with no project",
    argv: () => ["page", "create", "a/b"],
    code: "validation",
    rule: "page-name",
    place: "none",
  },
  {
    name: "create: a bad name is refused before stdin is read",
    argv: () => ["page", "create", "a/b", "--body", "-"],
    stdin: new Uint8Array([0xff]),
    code: "validation",
    rule: "page-name",
  },
  {
    name: "rename: a bad new name with no project",
    argv: () => ["page", "rename", "Install", "#1"],
    code: "validation",
    rule: "page-name",
    place: "none",
  },
  {
    name: "create: a body that is not UTF-8",
    argv: () => ["page", "create", "New", "--body", "-"],
    stdin: new Uint8Array([0xff, 0xfe, 0x41]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "update: a body that is not UTF-8",
    argv: () => ["page", "update", "Install", "--body", "-"],
    stdin: new Uint8Array([0xc3]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "create: --folder that does not exist",
    argv: () => ["page", "create", "New", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "create: --folder no folder could have",
    argv: () => ["page", "create", "New", "--folder", "guides//setup"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "list: --folder that does not exist",
    argv: () => ["page", "list", "--folder", "guides/nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "move: --folder that does not exist",
    argv: () => ["page", "move", "Install", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "update: --if-etag of the wrong form",
    argv: () => ["page", "update", "Install", "--body", "x", "--if-etag", "abc"],
    code: "validation",
    rule: "etag",
  },

  {
    name: "create: a name in use, in another case",
    argv: () => ["page", "create", "INSTALL", "--folder", "guides/setup"],
    code: "name-taken",
  },
  {
    name: "rename: to another page's name",
    argv: () => ["page", "rename", "Install", "home"],
    code: "name-taken",
  },

  {
    name: "update: another etag",
    argv: (etag) => ["page", "update", "Install", "--body", "x", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let etag: string;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let before: unknown;

  beforeAll(async () => {
    project = await pages();
    etag = (await showPage(project, "Install")).etag;
    before = ok(await run(["page", "list", "--json"], project));
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place], etag);
  });

  test("leave the pages as they were", async () => {
    expect(ok(await run(["page", "list", "--json"], project))).toEqual(before);
    expect((await showPage(project, "Home")).body).toBe("Welcome\n");
  });
});

describe("page names and bodies", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await pages();
    ok(await run(["folder", "create", "ZZMARKER-folder", "--json"], place));
    const start = ok(await run(["page", "list", "--json"], place));
    // Each round leaves the pages as it found them.
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      const create = [
        "page",
        "create",
        "ZZMARKER page",
        "--folder",
        "ZZMARKER-folder",
        "--body",
        "-",
      ];
      await expectOutcome([...create, ...extra], null, place, "ZZMARKER body");
      const loaded = await showPage(place, "ZZMARKER page");
      for (const [argv, code] of [
        [["page", "show", "zzmarker PAGE"], null],
        [["page", "list", "--folder", "zzmarker-FOLDER"], null],
        [["page", "list"], null],
        [["page", "update", "ZZMARKER page", "--body", "-"], null],
        [
          ["page", "update", "ZZMARKER page", "--body", "ZZMARKER", "--if-etag", "ZZMARKER"],
          "validation",
        ],
        [
          ["page", "update", "ZZMARKER page", "--body", "ZZMARKER", "--if-etag", loaded.etag],
          "conflict",
        ],
        [["page", "update", "ZZMARKER-none", "--body", "-"], "not-found"],
        [["page", "rename", "ZZMARKER page", "ZZMARKER renamed"], null],
        [["page", "rename", "ZZMARKER renamed", "ZZMARKER/bad"], "validation"],
        [["page", "rename", "ZZMARKER renamed", "Home"], "name-taken"],
        [["page", "rename", "ZZMARKER-none", "x"], "not-found"],
        [["page", "move", "ZZMARKER renamed", "--folder", ""], null],
        [["page", "move", "ZZMARKER renamed", "--folder", "ZZMARKER-none"], "validation"],
        [["page", "move", "ZZMARKER-none", "--folder", ""], "not-found"],
        [["page", "list", "--folder", "ZZMARKER-none"], "validation"],
        [["page", "show", "ZZMARKER-none"], "not-found"],
        [["page", "create", "ZZMARKER\x07"], "validation"],
        [["page", "create", "ZZMARKER renamed", "--folder", "ZZMARKER-none"], "validation"],
        [["page", "create", "zzmarker RENAMED"], "name-taken"],
        [["page", "delete", "ZZMARKER renamed"], null],
        [["page", "delete", "ZZMARKER-none"], "not-found"],
      ] as const) {
        await expectOutcome([...argv, ...extra], code, place, "ZZMARKER body");
      }
      expect(ok(await run(["page", "list", "--json"], place))).toEqual(start);
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"page update"');
    expect(logged).toContain('"command":"page delete"');
    expect(logged.toLowerCase()).not.toContain("zzmarker");
  });
});
