import { Database } from "bun:sqlite";
import { beforeAll, describe, expect, test } from "bun:test";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { COMMANDS } from "../../src/cli/commands.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { freshHome, registryOf, workFolder } from "../workspace.ts";
import { type Result, run as runWith } from "./harness.ts";

interface Place {
  readonly home: string;
  readonly cwd: string;
}

function run(argv: readonly string[], place: Place, stdin?: string | Uint8Array) {
  return runWith(argv, { ...place, commands: COMMANDS, ...(stdin === undefined ? {} : { stdin }) });
}

async function newProject(): Promise<Place> {
  const place = { home: freshHome(), cwd: workFolder() };
  const result = await run(["init", "--name", "demo"], place);
  if (result.exitCode !== 0) throw new Error(result.stderr);
  return place;
}

function databaseOf(home: string): Database {
  const [project] = registryOf(home).projects;
  if (project === undefined) throw new Error("no project");
  return new Database(projectDatabasePath(project.id, { HACOPA_HOME: home }));
}

/** One JSON document: a single line that parses. */
function oneDocument(text: string): unknown {
  expect(text).toEndWith("\n");
  expect(text.indexOf("\n")).toBe(text.length - 1);
  return JSON.parse(text);
}

function ok(result: Result): unknown {
  expect({ exitCode: result.exitCode, stderr: result.stderr }).toEqual({ exitCode: 0, stderr: "" });
  return oneDocument(result.stdout);
}

const ISO = /\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z/g;

/** Times and etags change on every run, so snapshots hold placeholders. */
function stable(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(stable);
  if (value === null || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, field]) => {
      if ((key === "created" || key === "updated") && typeof field === "string") {
        expect(field).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/);
        return [key, "<time>"];
      }
      if (key === "etag" && typeof field === "string") {
        expect(field).toMatch(/^[A-Za-z0-9]{6}$/);
        return [key, "<etag>"];
      }
      return [key, stable(field)];
    }),
  );
}

function stableText(text: string): string {
  return text.replace(ISO, "<time>").replace(/^etag {6}[A-Za-z0-9]{6}$/gm, "etag      <etag>");
}

describe("the JSON contract", () => {
  test("create, show, list, update and delete", async () => {
    const place = await newProject();
    const created = ok(
      await run(
        ["ticket", "create", "--title", "First", "--description", "-", "--tag", "cli", "--json"],
        place,
        "Body\nline 2",
      ),
    );
    expect(stable(created)).toMatchInlineSnapshot(`
      {
        "assignee": null,
        "category": "unstarted",
        "created": "<time>",
        "dependsOn": [],
        "description": 
      "Body
      line 2"
      ,
        "etag": "<etag>",
        "id": 1,
        "status": "Todo",
        "tags": [
          "cli",
        ],
        "title": "First",
        "updated": "<time>",
      }
    `);
    ok(
      await run(
        ["ticket", "create", "--title", "Second", "--tag", "b", "--assignee", "ada", "--json"],
        place,
      ),
    );
    const shownResult = await run(["ticket", "show", "1", "--json"], place);
    expect(stable(ok(shownResult))).toEqual(stable(created));
    const shown = shownResult.stdout;
    // The exact line, so field order and encoding are part of the contract too.
    expect(
      shown.replace(ISO, "<time>").replace(/"etag":"[A-Za-z0-9]{6}"/, '"etag":"<etag>"'),
    ).toMatchInlineSnapshot(`
      "{"id":1,"title":"First","description":"Body\\nline 2","status":"Todo","category":"unstarted","tags":["cli"],"assignee":null,"dependsOn":[],"created":"<time>","updated":"<time>","etag":"<etag>"}
      "
    `);
    expect(stable(ok(await run(["ticket", "list", "--json"], place)))).toMatchInlineSnapshot(`
      [
        {
          "assignee": null,
          "category": "unstarted",
          "created": "<time>",
          "dependsOn": [],
          "description": 
      "Body
      line 2"
      ,
          "etag": "<etag>",
          "id": 1,
          "status": "Todo",
          "tags": [
            "cli",
          ],
          "title": "First",
          "updated": "<time>",
        },
        {
          "assignee": "ada",
          "category": "unstarted",
          "created": "<time>",
          "dependsOn": [],
          "description": null,
          "etag": "<etag>",
          "id": 2,
          "status": "Todo",
          "tags": [
            "b",
          ],
          "title": "Second",
          "updated": "<time>",
        },
      ]
    `);
    const updated = await run(
      [
        "ticket",
        "update",
        "1",
        "--title",
        "First, renamed",
        "--add-tag",
        "docs",
        "--remove-tag",
        "cli",
        "--assignee",
        "grace",
        "--json",
      ],
      place,
    );
    expect(stable(ok(updated))).toMatchInlineSnapshot(`
      {
        "assignee": "grace",
        "category": "unstarted",
        "created": "<time>",
        "dependsOn": [],
        "description": 
      "Body
      line 2"
      ,
        "etag": "<etag>",
        "id": 1,
        "status": "Todo",
        "tags": [
          "docs",
        ],
        "title": "First, renamed",
        "updated": "<time>",
      }
    `);
    expect(
      stable(ok(await run(["ticket", "delete", "2", "--json"], place))),
    ).toMatchInlineSnapshot(`
      {
        "changedTicketIds": [],
        "deleted": {
          "assignee": "ada",
          "category": "unstarted",
          "created": "<time>",
          "dependsOn": [],
          "description": null,
          "etag": "<etag>",
          "id": 2,
          "status": "Todo",
          "tags": [
            "b",
          ],
          "title": "Second",
          "updated": "<time>",
        },
      }
    `);
  });

  test("an empty list is an empty array", async () => {
    const place = await newProject();
    expect(ok(await run(["ticket", "list", "--json"], place))).toEqual([]);
  });

  test("a ticket created without a description shows null", async () => {
    const place = await newProject();
    const ticket = ok(await run(["ticket", "create", "--title", "No body", "--json"], place));
    expect(ticket).toMatchObject({ description: null, assignee: null, tags: [] });
  });

  test("an update changes only the fields it names", async () => {
    const place = await newProject();
    await run(
      ["ticket", "create", "--title", "T", "--description", "D", "--assignee", "ada", "--tag", "x"],
      place,
    );
    const ticket = ok(await run(["ticket", "update", "1", "--title", "U", "--json"], place));
    expect(ticket).toMatchObject({ title: "U", description: "D", assignee: "ada", tags: ["x"] });
  });

  test('an empty --description or --assignee clears it; "-" reads stdin', async () => {
    const place = await newProject();
    await run(
      ["ticket", "create", "--title", "T", "--description", "D", "--assignee", "ada"],
      place,
    );
    const cleared = await run(
      ["ticket", "update", "1", "--description", "", "--assignee", "", "--json"],
      place,
    );
    expect(ok(cleared)).toMatchObject({ description: null, assignee: null });
    const piped = await run(
      ["ticket", "update", "1", "--description", "-", "--json"],
      place,
      "from stdin\n",
    );
    expect(ok(piped)).toMatchObject({ description: "from stdin\n" });
  });

  test("the list filters by status, category, tag and assignee, ignoring case", async () => {
    const place = await newProject();
    await run(["ticket", "create", "--title", "A", "--tag", "CLI", "--assignee", "Ada"], place);
    await run(["ticket", "create", "--title", "B", "--tag", "tui"], place);
    const ids = async (...flags: string[]) =>
      (ok(await run(["ticket", "list", "--json", ...flags], place)) as { id: number }[]).map(
        (t) => t.id,
      );
    expect(await ids("--tag", "cli")).toEqual([1]);
    expect(await ids("--assignee", "ADA")).toEqual([1]);
    expect(await ids("--status", "todo")).toEqual([1, 2]);
    expect(await ids("--category", "started")).toEqual([]);
    expect(await ids("--tag", "none")).toEqual([]);
  });
});

describe("human-readable output", () => {
  test("show, list, update and delete", async () => {
    const place = await newProject();
    const created = await run(
      ["ticket", "create", "--title", "First", "--description", "-", "--tag", "cli"],
      place,
      "Body\nline 2",
    );
    expect(stableText(created.stdout)).toMatchInlineSnapshot(`
      "ticket 1: First
      status    Todo (unstarted)
      tags      cli
      assignee  -
      depends   -
      created   <time>
      updated   <time>
      etag      <etag>

      Body
      line 2
      "
    `);
    await run(["ticket", "create", "--title", "Second", "--tag", "b", "--tag", "a"], place);
    await run(["ticket", "create", "--title", "Third", "--assignee", "ada"], place);
    const db = databaseOf(place.home);
    db.run("INSERT INTO ticket_dependency (ticket_id, depends_on_id) VALUES (2, 1), (3, 1)");
    db.close();
    expect(stableText((await run(["ticket", "show", "2"], place)).stdout)).toMatchInlineSnapshot(`
      "ticket 2: Second
      status    Todo (unstarted)
      tags      a, b
      assignee  -
      depends   1
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
    expect((await run(["ticket", "list"], place)).stdout).toMatchInlineSnapshot(`
      "1  Todo  First  [cli]
      2  Todo  Second  [a, b]
      3  Todo  Third  @ada
      "
    `);
    const updated = await run(["ticket", "update", "3", "--assignee", ""], place);
    expect(stableText(updated.stdout)).toMatchInlineSnapshot(`
      "ticket 3: Third
      status    Todo (unstarted)
      tags      -
      assignee  -
      depends   1
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
    expect((await run(["ticket", "delete", "1"], place)).stdout).toMatchInlineSnapshot(`
      "deleted ticket 1: First
      2 tickets lost a dependency: 2, 3
      "
    `);
    expect((await run(["ticket", "delete", "2"], place)).stdout).toMatchInlineSnapshot(`
      "deleted ticket 2: Second
      no ticket lost a dependency
      "
    `);
  });

  test("an empty list says so", async () => {
    const place = await newProject();
    expect((await run(["ticket", "list"], place)).stdout).toBe("no tickets\n");
  });

  // The title rule refuses control characters, so the escape is written to the database directly.
  test("a title holding an OSC 52 sequence prints with no ESC byte", async () => {
    const place = await newProject();
    await run(["ticket", "create", "--title", "placeholder"], place);
    const title = "Evil\x1b]52;c;SGVsbG8=\x07 title";
    const db = databaseOf(place.home);
    db.run("UPDATE ticket SET title = ? WHERE id = 1", [title]);
    db.close();
    for (const argv of [
      ["ticket", "show", "1"],
      ["ticket", "list"],
      ["ticket", "update", "1", "--assignee", "ada"],
    ]) {
      const result = await run(argv, place);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Evil title");
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    const json = await run(["ticket", "show", "1", "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("\\u001b]52");
    expect((ok(json) as { title: string }).title).toBe(title);
    const deleted = await run(["ticket", "delete", "1"], place);
    expect(deleted.stdout).toBe("deleted ticket 1: Evil title\nno ticket lost a dependency\n");
  });
});

interface Row {
  readonly name: string;
  readonly argv: (etag: string) => string[];
  readonly code: string;
  readonly rule?: string;
  /** The argument `details.argument` names. */
  readonly argument?: string;
  readonly stdin?: string | Uint8Array;
  /** Which project the row runs against. */
  readonly place?: "none" | "newer-schema";
}

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");
const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  [
    ["ticket", "create", "--title", "T"],
    ["ticket", "show", "1"],
    ["ticket", "list"],
    ["ticket", "update", "1", "--title", "T"],
    ["ticket", "delete", "1"],
  ].map((line) => ({
    name: `${line.slice(0, 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const ERROR_ROWS: readonly Row[] = [
  {
    name: "create: unknown flag",
    argv: () => ["ticket", "create", "--title", "T", "--bogus"],
    code: "usage",
  },
  { name: "create: missing --title", argv: () => ["ticket", "create"], code: "usage" },
  {
    name: "create: --title with no value",
    argv: () => ["ticket", "create", "--title"],
    code: "usage",
  },
  {
    name: "create: the description body given twice",
    argv: () => ["ticket", "create", "--title", "T", "--description", "-", "--description", "-"],
    code: "usage",
  },
  {
    name: "create: an argument",
    argv: () => ["ticket", "create", "1", "--title", "T"],
    code: "usage",
  },
  { name: "show: missing id", argv: () => ["ticket", "show"], code: "usage" },
  { name: "show: extra argument", argv: () => ["ticket", "show", "1", "2"], code: "usage" },
  ...["abc", "0", "1.5", "-1", "1e3", "01", " 1", "99999999999999999999"].map(
    (id): Row => ({
      name: `show: id ${JSON.stringify(id)}`,
      argv: () => ["ticket", "show", "--", id],
      code: "usage",
      argument: "id",
    }),
  ),
  { name: "show: -1 without -- is a flag", argv: () => ["ticket", "show", "-1"], code: "usage" },
  {
    name: "show: bad id with no project",
    argv: () => ["ticket", "show", "abc"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  {
    name: "show: unknown flag",
    argv: () => ["ticket", "show", "1", "--title", "T"],
    code: "usage",
  },
  { name: "list: unknown flag", argv: () => ["ticket", "list", "--bogus"], code: "usage" },
  { name: "list: an argument", argv: () => ["ticket", "list", "1"], code: "usage" },
  { name: "update: missing id", argv: () => ["ticket", "update", "--title", "T"], code: "usage" },
  {
    name: "update: bad id",
    argv: () => ["ticket", "update", "abc", "--title", "T"],
    code: "usage",
    argument: "id",
  },
  {
    name: "update: bad id with no project",
    argv: () => ["ticket", "update", "0", "--title", "T"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  { name: "update: no field", argv: () => ["ticket", "update", "1"], code: "usage" },
  {
    name: "update: no field with no project",
    argv: () => ["ticket", "update", "1"],
    code: "usage",
    place: "none",
  },
  {
    name: "update: only --if-etag",
    argv: (etag) => ["ticket", "update", "1", "--if-etag", etag],
    code: "usage",
  },
  {
    name: "update: unknown flag",
    argv: () => ["ticket", "update", "1", "--tag", "x"],
    code: "usage",
  },
  {
    name: "update: the description body given twice",
    argv: () => ["ticket", "update", "1", "--description", "-", "--description", "-"],
    code: "usage",
  },
  { name: "delete: missing id", argv: () => ["ticket", "delete"], code: "usage" },
  { name: "delete: bad id", argv: () => ["ticket", "delete", "0"], code: "usage", argument: "id" },
  {
    name: "delete: bad id with no project",
    argv: () => ["ticket", "delete", "1.5"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  { name: "delete: unknown flag", argv: () => ["ticket", "delete", "1", "--force"], code: "usage" },

  ...each("no project", "no-project", "none"),

  { name: "show: no such ticket", argv: () => ["ticket", "show", "99"], code: "not-found" },
  {
    name: "update: no such ticket",
    argv: () => ["ticket", "update", "99", "--title", "T"],
    code: "not-found",
  },
  { name: "delete: no such ticket", argv: () => ["ticket", "delete", "99"], code: "not-found" },

  {
    name: "create: blank title",
    argv: () => ["ticket", "create", "--title", "  "],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "create: empty title",
    argv: () => ["ticket", "create", "--title", ""],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "create: control character in the title",
    argv: () => ["ticket", "create", "--title", "a\x1b]52;c;eA==\x07"],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "create: newline in the title",
    argv: () => ["ticket", "create", "--title", "a\nb"],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "create: blank tag",
    argv: () => ["ticket", "create", "--title", "T", "--tag", " "],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "create: tab in a tag",
    argv: () => ["ticket", "create", "--title", "T", "--tag", "a\tb"],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "create: blank assignee",
    argv: () => ["ticket", "create", "--title", "T", "--assignee", " "],
    code: "validation",
    rule: "assignee",
  },
  {
    name: "create: control character in the assignee",
    argv: () => ["ticket", "create", "--title", "T", "--assignee", "a\x07"],
    code: "validation",
    rule: "assignee",
  },
  {
    name: "create: a description that is not UTF-8",
    argv: () => ["ticket", "create", "--title", "T", "--description", "-"],
    stdin: new Uint8Array([0xff, 0xfe, 0x41]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "list: unknown status",
    argv: () => ["ticket", "list", "--status", "Nope"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "list: unknown category",
    argv: () => ["ticket", "list", "--category", "nope"],
    code: "validation",
    rule: "unknown-category",
  },
  {
    name: "update: blank title",
    argv: () => ["ticket", "update", "1", "--title", " "],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "update: control character in the title",
    argv: () => ["ticket", "update", "1", "--title", "a\x1b[2J"],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "update: bad tag to add",
    argv: () => ["ticket", "update", "1", "--add-tag", ""],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "update: bad tag to remove",
    argv: () => ["ticket", "update", "1", "--remove-tag", "a\nb"],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "update: bad assignee",
    argv: () => ["ticket", "update", "1", "--assignee", "\t"],
    code: "validation",
    rule: "assignee",
  },
  {
    name: "update: --if-etag of the wrong form",
    argv: () => ["ticket", "update", "1", "--title", "T", "--if-etag", "abc"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "update: a description that is not UTF-8",
    argv: () => ["ticket", "update", "1", "--description", "-"],
    stdin: new Uint8Array([0xc3]),
    code: "validation",
    rule: "body-utf8",
  },

  {
    name: "update: another etag",
    argv: (etag) => ["ticket", "update", "1", "--title", "T", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let etag: string;
  let places: Record<NonNullable<Row["place"]>, Place>;

  beforeAll(async () => {
    project = await newProject();
    ok(await run(["ticket", "create", "--title", "Kept", "--json"], project));
    etag = (ok(await run(["ticket", "show", "1", "--json"], project)) as { etag: string }).etag;
    const newer = await newProject();
    ok(await run(["ticket", "create", "--title", "Kept", "--json"], newer));
    const db = databaseOf(newer.home);
    db.run("PRAGMA user_version = 99");
    db.close();
    places = { none: { home: project.home, cwd: workFolder() }, "newer-schema": newer };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    const place = row.place === undefined ? project : places[row.place];
    const exit = row.code === "usage" ? 2 : 1;
    const result = await run(["--json", ...row.argv(etag)], place, row.stdin);
    expect({ exitCode: result.exitCode, stdout: result.stdout }).toEqual({
      exitCode: exit,
      stdout: "",
    });
    const { error } = oneDocument(result.stderr) as {
      error: { code: string; message: string; details: { rule?: string; argument?: string } };
    };
    expect(error.code).toBe(row.code);
    if (row.rule !== undefined) expect(error.details.rule).toBe(row.rule);
    if (row.argument !== undefined) expect(error.details.argument).toBe(row.argument);
    const human = await run(row.argv(etag), place, row.stdin);
    expect(human.exitCode).toBe(exit);
    expect(human.stdout).toBe("");
    expect(human.stderr).toMatch(/^hacopa: [^\n]+\n$/);
  });

  test("leave the ticket as it was", async () => {
    const ticket = ok(await run(["ticket", "show", "1", "--json"], project));
    expect(ticket).toMatchObject({ title: "Kept", etag });
  });
});

describe("ticket content", () => {
  test("never reaches the log folder, at info and at debug", async () => {
    const place = await newProject();
    const extras = [[], ["--debug"], ["--json"], ["--debug", "--json"]];
    for (const [index, extra] of extras.entries()) {
      const id = String(index + 1);
      const created = await run(
        [
          "ticket",
          "create",
          "--title",
          "ZZMARKER title",
          "--description",
          "-",
          "--tag",
          "ZZMARKER-tag",
          "--assignee",
          "ZZMARKER-who",
          ...extra,
        ],
        place,
        "ZZMARKER body",
      );
      expect(created.exitCode).toBe(0);
      const updated = await run(
        [
          "ticket",
          "update",
          id,
          "--title",
          "ZZMARKER again",
          "--description",
          "-",
          "--add-tag",
          "ZZMARKER-added",
          "--remove-tag",
          "ZZMARKER-tag",
          "--assignee",
          "ZZMARKER-other",
          ...extra,
        ],
        place,
        "ZZMARKER new body",
      );
      expect(updated.exitCode).toBe(0);
      for (const argv of [
        ["ticket", "show", id],
        ["ticket", "list", "--tag", "ZZMARKER-added", "--assignee", "ZZMARKER-other"],
        ["ticket", "show", "ZZMARKER"],
        ["ticket", "update", id, "--title", "ZZMARKER\x07"],
        ["ticket", "update", id, "--if-etag", "ZZMARKER", "--title", "T"],
        ["ticket", "delete", id],
      ]) {
        await run([...argv, ...extra], place);
      }
    }
    const folder = join(place.home, "logs");
    const files = readdirSync(folder);
    const logged = files.map((name) => readFileSync(join(folder, name), "utf8")).join("");
    expect(logged).toContain('"command":"ticket update"');
    expect(logged).not.toContain("ZZMARKER");
  });

  test("never reaches an error message", async () => {
    const place = await newProject();
    await run(["ticket", "create", "--title", "T"], place);
    for (const argv of [
      ["ticket", "create", "--title", "ZZMARKER\x1b"],
      ["ticket", "create", "--title", "T", "--tag", "ZZMARKER\n"],
      ["ticket", "create", "--title", "T", "--assignee", "ZZMARKER\t"],
      ["ticket", "update", "1", "--title", "ZZMARKER\x07"],
      ["ticket", "update", "1", "--add-tag", "ZZMARKER\x07"],
      ["ticket", "update", "1", "--assignee", "ZZMARKER\x07"],
      ["ticket", "update", "1", "--title", "T", "--if-etag", "ZZMARKER"],
      ["ticket", "show", "ZZMARKER"],
      ["ticket", "delete", "ZZMARKER"],
    ]) {
      for (const json of [[], ["--json"]]) {
        const result = await run([...argv, ...json], place);
        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).not.toContain("ZZMARKER");
      }
    }
  });
});
