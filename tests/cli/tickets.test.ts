import { beforeAll, describe, expect, test } from "bun:test";
import { createPlan } from "../../src/service/plans.ts";
import {
  databaseOf,
  type ErrorRow,
  expectErrorRow,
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
  withHandle,
} from "./project-calls.ts";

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
        "milestone": null,
        "status": "To do",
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
    expect(stable(ok(shownResult))).toEqual({ ...(stable(created) as object), commentCount: 0 });
    const shown = shownResult.stdout;
    // The exact line, so field order and encoding are part of the contract too.
    expect(
      shown.replace(ISO, "<time>").replace(/"etag":"[A-Za-z0-9]{6}"/, '"etag":"<etag>"'),
    ).toMatchInlineSnapshot(`
      "{"id":1,"title":"First","description":"Body\\nline 2","status":"To do","category":"unstarted","tags":["cli"],"assignee":null,"milestone":null,"dependsOn":[],"created":"<time>","updated":"<time>","etag":"<etag>","commentCount":0}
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
          "milestone": null,
          "status": "To do",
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
          "milestone": null,
          "status": "To do",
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
        "milestone": null,
        "status": "To do",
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
        "changedPlanIds": [],
        "changedTicketIds": [],
        "deleted": {
          "assignee": "ada",
          "category": "unstarted",
          "created": "<time>",
          "dependsOn": [],
          "description": null,
          "etag": "<etag>",
          "id": 2,
          "milestone": null,
          "status": "To do",
          "tags": [
            "b",
          ],
          "title": "Second",
          "updated": "<time>",
        },
      }
    `);
  });

  test("delete lists the plans whose lists named the ticket", async () => {
    const place = await newProject();
    for (const title of ["First", "Second"]) {
      ok(await run(["ticket", "create", "--title", title, "--json"], place));
    }
    await withHandle(place, async (project) => {
      await createPlan(project, { name: "Includes", include: { tickets: [1, 2] } });
      await createPlan(project, { name: "Other", include: { tickets: [2] } });
      await createPlan(project, { name: "Excludes", exclude: { tickets: [1] } });
    });
    const deletion = ok(await run(["ticket", "delete", "1", "--json"], place));
    expect((stable(deletion) as Record<string, unknown>).changedPlanIds).toMatchInlineSnapshot(`
      [
        1,
        3,
      ]
    `);
    expect((await run(["ticket", "delete", "2"], place)).stdout).toMatchInlineSnapshot(`
      "deleted ticket 2: Second
      no ticket lost a dependency
      2 plans changed: 1, 2
      "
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
    expect(await ids("--status", "to do")).toEqual([1, 2]);
    expect(await ids("--category", "started")).toEqual([]);
    expect(await ids("--tag", "none")).toEqual([]);
  });
});

async function threeTickets(): Promise<Place> {
  const place = await newProject();
  for (const title of ["First", "Second", "Third"]) {
    ok(await run(["ticket", "create", "--title", title, "--json"], place));
  }
  return place;
}

async function listedIds(place: Place): Promise<number[]> {
  return (ok(await run(["ticket", "list", "--json"], place)) as { id: number }[]).map((t) => t.id);
}

describe("status, dependencies and moves", () => {
  test("create with --status and --depends-on", async () => {
    const place = await threeTickets();
    const created = await run(
      [
        "ticket",
        "create",
        "--title",
        "Fourth",
        "--status",
        "in PROGRESS",
        "--depends-on",
        "3,1,3",
        "--json",
      ],
      place,
    );
    expect(stable(ok(created))).toMatchInlineSnapshot(`
      {
        "assignee": null,
        "category": "started",
        "created": "<time>",
        "dependsOn": [
          1,
          3,
        ],
        "description": null,
        "etag": "<etag>",
        "id": 4,
        "milestone": null,
        "status": "In progress",
        "tags": [],
        "title": "Fourth",
        "updated": "<time>",
      }
    `);
    const none = ok(
      await run(["ticket", "create", "--title", "F", "--depends-on", "", "--json"], place),
    );
    expect(none).toMatchObject({ status: "To do", dependsOn: [] });
  });

  test("update --depends-on 2,3, then 2 --depends-on 1 is a cycle with its path", async () => {
    const place = await threeTickets();
    const updated = ok(
      await run(["ticket", "update", "1", "--depends-on", "2,3", "--json"], place),
    );
    expect(updated).toMatchObject({ id: 1, dependsOn: [2, 3] });
    const cycle = await run(["ticket", "update", "2", "--depends-on", "1", "--json"], place);
    expect([cycle.exitCode, cycle.stdout]).toEqual([1, ""]);
    expect(oneDocument(cycle.stderr)).toMatchInlineSnapshot(`
      {
        "error": {
          "code": "validation",
          "details": {
            "id": 2,
            "path": [
              2,
              1,
              2,
            ],
            "rule": "cycle",
          },
          "message": "ticket 2 cannot depend on ticket 1: it would make the cycle 2 -> 1 -> 2",
        },
      }
    `);
    expect(ok(await run(["ticket", "show", "2", "--json"], place))).toMatchObject({
      dependsOn: [],
    });
  });

  test("--add-dep and --remove-dep repeat, and every flag of one update is one edit", async () => {
    const place = await threeTickets();
    const before = ok(await run(["ticket", "show", "1", "--json"], place)) as { etag: string };
    const updated = ok(
      await run(
        [
          "ticket",
          "update",
          "1",
          "--depends-on",
          "2",
          "--add-dep",
          "3",
          "--add-dep",
          "2",
          "--status",
          "done",
          "--title",
          "First, done",
          "--if-etag",
          before.etag,
          "--json",
        ],
        place,
      ),
    ) as { etag: string };
    expect(stable(updated)).toMatchInlineSnapshot(`
      {
        "assignee": null,
        "category": "complete",
        "created": "<time>",
        "dependsOn": [
          2,
          3,
        ],
        "description": null,
        "etag": "<etag>",
        "id": 1,
        "milestone": null,
        "status": "Done",
        "tags": [],
        "title": "First, done",
        "updated": "<time>",
      }
    `);
    expect(updated.etag).not.toBe(before.etag);
    expect(ok(await run(["ticket", "show", "1", "--json"], place))).toEqual({
      ...updated,
      commentCount: 0,
    });
    const removed = ok(
      await run(
        ["ticket", "update", "1", "--remove-dep", "2", "--remove-dep", "9", "--json"],
        place,
      ),
    );
    expect(removed).toMatchObject({ dependsOn: [3] });
    const cleared = ok(await run(["ticket", "update", "1", "--depends-on", "", "--json"], place));
    expect(cleared).toMatchObject({ dependsOn: [] });
  });

  test("update --status works for every listed status, by name ignoring case", async () => {
    const place = await threeTickets();
    const statuses = ok(await run(["status", "list", "--json"], place)) as {
      name: string;
      category: string;
    }[];
    for (const status of statuses) {
      for (const name of [status.name, status.name.toUpperCase()]) {
        const ticket = ok(await run(["ticket", "update", "1", "--status", name, "--json"], place));
        expect(ticket).toMatchObject({ status: status.name, category: status.category });
      }
    }
    const unknown = await run(["ticket", "update", "1", "--status", "Someday", "--json"], place);
    expect(unknown.exitCode).toBe(1);
    expect(oneDocument(unknown.stderr)).toMatchObject({
      error: {
        code: "validation",
        details: { rule: "unknown-status", statuses: statuses.map((s) => s.name) },
      },
    });
  });

  test("move 3 --before 1, --after, --top and --bottom", async () => {
    const place = await threeTickets();
    const before = ok(await run(["ticket", "show", "3", "--json"], place));
    const moved = ok(
      await run(["ticket", "move", "3", "--before", "1", "--json"], place),
    ) as object;
    expect(before).toEqual({ ...moved, commentCount: 0 });
    expect(stable(moved)).toMatchInlineSnapshot(`
      {
        "assignee": null,
        "category": "unstarted",
        "created": "<time>",
        "dependsOn": [],
        "description": null,
        "etag": "<etag>",
        "id": 3,
        "milestone": null,
        "status": "To do",
        "tags": [],
        "title": "Third",
        "updated": "<time>",
      }
    `);
    expect(await listedIds(place)).toEqual([3, 1, 2]);
    ok(await run(["ticket", "move", "3", "--after", "2", "--json"], place));
    expect(await listedIds(place)).toEqual([1, 2, 3]);
    ok(await run(["ticket", "move", "2", "--top", "--json"], place));
    expect(await listedIds(place)).toEqual([2, 1, 3]);
    ok(await run(["ticket", "move", "2", "--bottom", "--json"], place));
    expect(await listedIds(place)).toEqual([1, 3, 2]);
    ok(await run(["ticket", "move", "2", "--bottom", "--json"], place));
    expect(await listedIds(place)).toEqual([1, 3, 2]);
  });

  test("human-readable move", async () => {
    const place = await threeTickets();
    const moved = await run(["ticket", "move", "3", "--top"], place);
    expect(stableText(moved.stdout)).toMatchInlineSnapshot(`
      "ticket 3: Third
      status    To do (unstarted)
      tags      -
      assignee  -
      milestone -
      depends   -
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
  });
});

describe("milestones", () => {
  async function withMilestones(): Promise<Place> {
    const place = await newProject();
    ok(await run(["milestone", "create", "Alpha", "--json"], place));
    ok(await run(["milestone", "create", "Milestone 1: core", "--json"], place));
    return place;
  }

  test("create, update and list name the milestone, ignoring case", async () => {
    const place = await withMilestones();
    const created = ok(
      await run(["ticket", "create", "--title", "First", "--milestone", "ALPHA", "--json"], place),
    );
    expect(stable(created)).toMatchInlineSnapshot(`
      {
        "assignee": null,
        "category": "unstarted",
        "created": "<time>",
        "dependsOn": [],
        "description": null,
        "etag": "<etag>",
        "id": 1,
        "milestone": "Alpha",
        "status": "To do",
        "tags": [],
        "title": "First",
        "updated": "<time>",
      }
    `);
    ok(await run(["ticket", "create", "--title", "Second", "--json"], place));
    const moved = ok(
      await run(["ticket", "update", "2", "--milestone", "milestone 1: CORE", "--json"], place),
    );
    expect(moved).toMatchObject({ id: 2, milestone: "Milestone 1: core" });
    const shown = ok(await run(["ticket", "show", "2", "--json"], place));
    expect(shown).toMatchObject({ milestone: "Milestone 1: core" });
    const ids = async (...flags: string[]) =>
      (ok(await run(["ticket", "list", "--json", ...flags], place)) as { id: number }[]).map(
        (t) => t.id,
      );
    expect(await ids("--milestone", "alpha")).toEqual([1]);
    expect(await ids("--milestone", "Milestone 1: Core", "--status", "to do")).toEqual([2]);
    ok(await run(["milestone", "create", "Empty", "--json"], place));
    expect(await ids("--milestone", "empty")).toEqual([]);
  });

  test("an empty --milestone clears it on update and is none on create", async () => {
    const place = await withMilestones();
    const none = ok(
      await run(["ticket", "create", "--title", "T", "--milestone", "", "--json"], place),
    );
    expect(none).toMatchObject({ milestone: null });
    const set = ok(await run(["ticket", "update", "1", "--milestone", "Alpha", "--json"], place));
    expect(set).toMatchObject({ milestone: "Alpha" });
    const cleared = ok(await run(["ticket", "update", "1", "--milestone", "", "--json"], place));
    expect(cleared).toMatchObject({ milestone: null, title: "T" });
    expect((cleared as { etag: string }).etag).not.toBe((set as { etag: string }).etag);
  });

  test("an unknown milestone lists the milestones in details", async () => {
    const place = await withMilestones();
    const result = await run(
      ["ticket", "create", "--title", "T", "--milestone", "Beta", "--json"],
      place,
    );
    expect(result.exitCode).toBe(1);
    expect(oneDocument(result.stderr)).toMatchInlineSnapshot(`
      {
        "error": {
          "code": "validation",
          "details": {
            "milestones": [
              "Alpha",
              "Milestone 1: core",
            ],
            "name": "Beta",
            "rule": "unknown-milestone",
          },
          "message": "no milestone is named "Beta"; the milestones: Alpha, Milestone 1: core",
        },
      }
    `);
  });

  test("show and list text name the milestone", async () => {
    const place = await withMilestones();
    await run(
      ["ticket", "create", "--title", "First", "--milestone", "alpha", "--tag", "cli"],
      place,
    );
    await run(["ticket", "create", "--title", "Second", "--assignee", "ada"], place);
    await run(
      [
        "ticket",
        "create",
        "--title",
        "Third",
        "--milestone",
        "Milestone 1: core",
        "--assignee",
        "ada",
      ],
      place,
    );
    expect(stableText((await run(["ticket", "show", "1"], place)).stdout)).toMatchInlineSnapshot(`
      "ticket 1: First
      status    To do (unstarted)
      tags      cli
      assignee  -
      milestone Alpha
      depends   -
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
    expect((await run(["ticket", "list"], place)).stdout).toMatchInlineSnapshot(`
      "1  To do  First  [cli]  (Alpha)
      2  To do  Second  @ada
      3  To do  Third  @ada  (Milestone 1: core)
      "
    `);
    const updated = await run(["ticket", "update", "1", "--milestone", ""], place);
    expect(stableText(updated.stdout)).toMatchInlineSnapshot(`
      "ticket 1: First
      status    To do (unstarted)
      tags      cli
      assignee  -
      milestone -
      depends   -
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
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
      status    To do (unstarted)
      tags      cli
      assignee  -
      milestone -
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
      status    To do (unstarted)
      tags      a, b
      assignee  -
      milestone -
      depends   1
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
    expect((await run(["ticket", "list"], place)).stdout).toMatchInlineSnapshot(`
      "1  To do  First  [cli]
      2  To do  Second  [a, b]
      3  To do  Third  @ada
      "
    `);
    const updated = await run(["ticket", "update", "3", "--assignee", ""], place);
    expect(stableText(updated.stdout)).toMatchInlineSnapshot(`
      "ticket 3: Third
      status    To do (unstarted)
      tags      -
      assignee  -
      milestone -
      depends   1
      created   <time>
      updated   <time>
      etag      <etag>
      "
    `);
    expect((await run(["ticket", "delete", "1"], place)).stdout).toMatchInlineSnapshot(`
      "deleted ticket 1: First
      2 tickets lost a dependency: 2, 3
      no plan changed
      "
    `);
    expect((await run(["ticket", "delete", "2"], place)).stdout).toMatchInlineSnapshot(`
      "deleted ticket 2: Second
      no ticket lost a dependency
      no plan changed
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
    expect(deleted.stdout).toBe(
      "deleted ticket 1: Evil title\nno ticket lost a dependency\nno plan changed\n",
    );
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");
const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  [
    ["ticket", "create", "--title", "T"],
    ["ticket", "show", "1"],
    ["ticket", "list"],
    ["ticket", "update", "1", "--title", "T"],
    ["ticket", "move", "1", "--top"],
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

  ...[",", "a", "0", "01", "1.5", "2,,1", "1,", ",1", "1, 2", "1;2"].map(
    (ids): Row => ({
      name: `create: --depends-on ${JSON.stringify(ids)}`,
      argv: () => ["ticket", "create", "--title", "T", "--depends-on", ids],
      code: "usage",
      flag: "--depends-on",
    }),
  ),
  {
    name: "create: bad --depends-on with no project",
    argv: () => ["ticket", "create", "--title", "T", "--depends-on", "x"],
    code: "usage",
    flag: "--depends-on",
    place: "none",
  },
  {
    name: "create: --depends-on given twice",
    argv: () => ["ticket", "create", "--title", "T", "--depends-on", "1", "--depends-on", "1"],
    code: "usage",
    flag: "--depends-on",
  },
  {
    name: "create: --status with no value",
    argv: () => ["ticket", "create", "--title", "T", "--status"],
    code: "usage",
    flag: "--status",
  },
  {
    name: "update: --depends-on of a bad id",
    argv: () => ["ticket", "update", "1", "--depends-on", "2,abc"],
    code: "usage",
    flag: "--depends-on",
  },
  {
    name: "update: --add-dep of two ids",
    argv: () => ["ticket", "update", "1", "--add-dep", "2,3"],
    code: "usage",
    flag: "--add-dep",
  },
  {
    name: "update: --add-dep of a bad id after a good one",
    argv: () => ["ticket", "update", "1", "--add-dep", "2", "--add-dep", "-2"],
    code: "usage",
    flag: "--add-dep",
  },
  {
    name: "update: --remove-dep 0",
    argv: () => ["ticket", "update", "1", "--remove-dep", "0"],
    code: "usage",
    flag: "--remove-dep",
  },
  {
    name: "update: --remove-dep empty",
    argv: () => ["ticket", "update", "1", "--remove-dep", ""],
    code: "usage",
    flag: "--remove-dep",
  },
  {
    name: "update: bad --add-dep with no project",
    argv: () => ["ticket", "update", "1", "--add-dep", "x"],
    code: "usage",
    flag: "--add-dep",
    place: "none",
  },
  {
    name: "update: --status given twice",
    argv: () => ["ticket", "update", "1", "--status", "Done", "--status", "To do"],
    code: "usage",
    flag: "--status",
  },
  { name: "move: missing id", argv: () => ["ticket", "move", "--top"], code: "usage" },
  {
    name: "move: extra argument",
    argv: () => ["ticket", "move", "1", "2", "--top"],
    code: "usage",
    argument: "2",
  },
  {
    name: "move: bad id",
    argv: () => ["ticket", "move", "abc", "--top"],
    code: "usage",
    argument: "id",
  },
  {
    name: "move: bad id with no project",
    argv: () => ["ticket", "move", "0", "--top"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  { name: "move: no place", argv: () => ["ticket", "move", "1"], code: "usage" },
  {
    name: "move: no place with no project",
    argv: () => ["ticket", "move", "1"],
    code: "usage",
    place: "none",
  },
  {
    name: "move: --top and --bottom",
    argv: () => ["ticket", "move", "1", "--top", "--bottom"],
    code: "usage",
  },
  {
    name: "move: --before and --after",
    argv: () => ["ticket", "move", "1", "--before", "2", "--after", "2"],
    code: "usage",
  },
  {
    name: "move: --before and --top",
    argv: () => ["ticket", "move", "1", "--before", "2", "--top"],
    code: "usage",
  },
  {
    name: "move: --before a bad id",
    argv: () => ["ticket", "move", "1", "--before", "abc"],
    code: "usage",
    flag: "--before",
  },
  {
    name: "move: --after 0",
    argv: () => ["ticket", "move", "1", "--after", "0"],
    code: "usage",
    flag: "--after",
  },
  {
    name: "move: --before given twice",
    argv: () => ["ticket", "move", "1", "--before", "2", "--before", "2"],
    code: "usage",
    flag: "--before",
  },
  {
    name: "move: --top with a value",
    argv: () => ["ticket", "move", "1", "--top=yes"],
    code: "usage",
    flag: "--top",
  },
  {
    name: "move: unknown flag",
    argv: () => ["ticket", "move", "1", "--first"],
    code: "usage",
    flag: "--first",
  },

  {
    name: "move: no such ticket",
    argv: () => ["ticket", "move", "99", "--top"],
    code: "not-found",
  },
  {
    name: "update: no such ticket, with --status",
    argv: () => ["ticket", "update", "99", "--status", "Done"],
    code: "not-found",
  },

  {
    name: "create: unknown status",
    argv: () => ["ticket", "create", "--title", "T", "--status", "Someday"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "create: a dependency that is no ticket",
    argv: () => ["ticket", "create", "--title", "T", "--depends-on", "1,99"],
    code: "validation",
    rule: "unknown-dependency",
  },
  {
    name: "update: unknown status",
    argv: () => ["ticket", "update", "1", "--status", "Someday"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "update: --depends-on a ticket that is no ticket",
    argv: () => ["ticket", "update", "1", "--depends-on", "99"],
    code: "validation",
    rule: "unknown-dependency",
  },
  {
    name: "update: --add-dep a ticket that is no ticket",
    argv: () => ["ticket", "update", "1", "--add-dep", "99"],
    code: "validation",
    rule: "unknown-dependency",
  },
  {
    name: "update: depend on itself",
    argv: () => ["ticket", "update", "1", "--add-dep", "1"],
    code: "validation",
    rule: "self-dependency",
  },
  {
    name: "update: a cycle",
    argv: () => ["ticket", "update", "1", "--depends-on", "2"],
    code: "validation",
    rule: "cycle",
  },
  {
    name: "update: a cycle, with a status change in the same call",
    argv: () => ["ticket", "update", "1", "--status", "Done", "--add-dep", "2"],
    code: "validation",
    rule: "cycle",
  },
  {
    name: "move: --before a ticket that is no ticket",
    argv: () => ["ticket", "move", "1", "--before", "99"],
    code: "validation",
    rule: "unknown-ticket",
  },
  {
    name: "move: --after itself",
    argv: () => ["ticket", "move", "1", "--after", "1"],
    code: "validation",
    rule: "same-ticket",
  },

  {
    name: "update: another etag, with --status",
    argv: (etag) => ["ticket", "update", "1", "--status", "Done", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with --depends-on",
    argv: (etag) => ["ticket", "update", "1", "--depends-on", "", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, before the cycle it would make",
    argv: (etag) => ["ticket", "update", "1", "--add-dep", "2", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },

  {
    name: "create: --milestone with no value",
    argv: () => ["ticket", "create", "--title", "T", "--milestone"],
    code: "usage",
    flag: "--milestone",
  },
  {
    name: "update: --milestone given twice",
    argv: () => ["ticket", "update", "1", "--milestone", "Alpha", "--milestone", ""],
    code: "usage",
    flag: "--milestone",
  },
  {
    name: "create: unknown milestone",
    argv: () => ["ticket", "create", "--title", "T", "--milestone", "Someday"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "update: unknown milestone",
    argv: () => ["ticket", "update", "1", "--milestone", "Someday"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "list: unknown milestone",
    argv: () => ["ticket", "list", "--milestone", "Someday"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "list: empty milestone",
    argv: () => ["ticket", "list", "--milestone", ""],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "update: no such ticket, with --milestone",
    argv: () => ["ticket", "update", "99", "--milestone", "Alpha"],
    code: "not-found",
  },
  {
    name: "update: another etag, with --milestone",
    argv: (etag) => ["ticket", "update", "1", "--milestone", "alpha", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with an unknown milestone",
    argv: (etag) => [
      "ticket",
      "update",
      "1",
      "--milestone",
      "Someday",
      "--if-etag",
      otherEtag(etag),
    ],
    code: "validation",
    rule: "unknown-milestone",
  },
];

describe("every error path", () => {
  let project: Place;
  let etag: string;
  let places: Record<NonNullable<Row["place"]>, Place>;

  beforeAll(async () => {
    project = await newProject();
    ok(await run(["milestone", "create", "Alpha", "--json"], project));
    ok(await run(["ticket", "create", "--title", "Kept", "--json"], project));
    ok(
      await run(["ticket", "create", "--title", "Second", "--depends-on", "1", "--json"], project),
    );
    etag = (ok(await run(["ticket", "show", "1", "--json"], project)) as { etag: string }).etag;
    const newer = await newerSchemaProject();
    places = { none: noProject(project), "newer-schema": newer };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    const place = row.place === undefined ? project : places[row.place];
    await expectErrorRow(row, place, etag);
  });

  test("leave the tickets as they were", async () => {
    const tickets = ok(await run(["ticket", "list", "--json"], project));
    expect(tickets).toMatchObject([
      { id: 1, title: "Kept", status: "To do", milestone: null, dependsOn: [], etag },
      { id: 2, title: "Second", dependsOn: [1] },
    ]);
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
        ["ticket", "create", "--title", "T", "--status", "ZZMARKER"],
        ["ticket", "create", "--title", "T", "--depends-on", "ZZMARKER"],
        ["ticket", "update", id, "--status", "ZZMARKER"],
        ["ticket", "create", "--title", "T", "--milestone", "ZZMARKER"],
        ["ticket", "update", id, "--milestone", "ZZMARKER"],
        ["ticket", "list", "--milestone", "ZZMARKER"],
        ["ticket", "update", id, "--depends-on", "ZZMARKER"],
        ["ticket", "update", id, "--add-dep", "ZZMARKER", "--remove-dep", "ZZMARKER"],
        ["ticket", "move", "ZZMARKER", "--before", "ZZMARKER"],
        ["ticket", "move", id, "--after", "ZZMARKER"],
        ["ticket", "delete", id],
      ]) {
        await run([...argv, ...extra], place);
      }
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"ticket update"');
    expect(logged).toContain('"command":"ticket move"');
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
      ["ticket", "create", "--title", "T", "--depends-on", "1,ZZMARKER"],
      ["ticket", "update", "1", "--depends-on", "ZZMARKER"],
      ["ticket", "update", "1", "--add-dep", "ZZMARKER"],
      ["ticket", "update", "1", "--remove-dep", "ZZMARKER"],
      ["ticket", "move", "ZZMARKER", "--top"],
      ["ticket", "move", "1", "--before", "ZZMARKER"],
    ]) {
      for (const json of [[], ["--json"]]) {
        const result = await run([...argv, ...json], place);
        expect(result.exitCode).not.toBe(0);
        expect(result.stderr).not.toContain("ZZMARKER");
      }
    }
  });
});
