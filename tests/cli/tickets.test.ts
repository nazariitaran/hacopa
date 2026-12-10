import { beforeAll, describe, expect, test } from "bun:test";
import { createPlan } from "../../src/service/plans.ts";
import {
  databaseOf,
  type ErrorRow,
  expectErrorRow,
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
    expect(stable(created)).toEqual({
      id: 1,
      title: "First",
      description: "Body\nline 2",
      status: "To do",
      category: "unstarted",
      tags: ["cli"],
      assignee: null,
      milestone: null,
      dependsOn: [],
      created: "<time>",
      updated: "<time>",
      etag: "<etag>",
    });
    ok(
      await run(
        ["ticket", "create", "--title", "Second", "--tag", "b", "--assignee", "ada", "--json"],
        place,
      ),
    );
    const shownResult = await run(["ticket", "show", "1", "--json"], place);
    expect(stable(ok(shownResult))).toEqual({ ...(stable(created) as object), commentCount: 0 });
    expect(ok(await run(["ticket", "list", "--json"], place))).toMatchObject([
      { id: 1, title: "First", tags: ["cli"], assignee: null },
      { id: 2, title: "Second", tags: ["b"], assignee: "ada", description: null },
    ]);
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
    expect(ok(updated)).toMatchObject({
      id: 1,
      title: "First, renamed",
      description: "Body\nline 2",
      tags: ["docs"],
      assignee: "grace",
    });
    expect(ok(await run(["ticket", "delete", "2", "--json"], place))).toMatchObject({
      deleted: { id: 2, title: "Second", assignee: "ada", tags: ["b"] },
      changedTicketIds: [],
    });
  });

  test("delete leaves the plans whose filters name the ticket as they were", async () => {
    const place = await newProject();
    for (const title of ["First", "Second"]) {
      ok(await run(["ticket", "create", "--title", title, "--json"], place));
    }
    await withHandle(place, async (project) => {
      await createPlan(project, { name: "Includes", filter: "id in (1, 2)" });
    });
    const before = ok(await run(["plan", "list", "--json"], place));
    const deletion = ok(await run(["ticket", "delete", "1", "--json"], place));
    expect(deletion).not.toHaveProperty("changedPlanIds");
    expect(ok(await run(["plan", "list", "--json"], place))).toEqual([
      { ...(before as object[])[0], missing: [{ field: "id", value: 1 }], tickets: 1 },
    ]);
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
    expect(ok(created)).toMatchObject({
      id: 4,
      title: "Fourth",
      status: "In progress",
      category: "started",
      dependsOn: [1, 3],
    });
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
    expect(oneDocument(cycle.stderr)).toMatchObject({
      error: {
        code: "validation",
        details: { rule: "cycle", id: 2, path: [2, 1, 2] },
      },
    });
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
          "--if-match",
          before.etag,
          "--json",
        ],
        place,
      ),
    ) as { etag: string };
    expect(updated).toMatchObject({
      id: 1,
      title: "First, done",
      status: "Done",
      category: "complete",
      dependsOn: [2, 3],
    });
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
    expect(created).toMatchObject({ id: 1, title: "First", milestone: "Alpha" });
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
    expect(oneDocument(result.stderr)).toMatchObject({
      error: {
        code: "validation",
        details: {
          rule: "unknown-milestone",
          name: "Beta",
          milestones: ["Alpha", "Milestone 1: core"],
        },
      },
    });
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
    expect((await run(["ticket", "show", "1"], place)).stdout).toContain("milestone Alpha\n");
    expect((await run(["ticket", "list"], place)).stdout).toBe(
      "1  To do  First  [cli]  (Alpha)\n2  To do  Second  @ada\n3  To do  Third  @ada  (Milestone 1: core)\n",
    );
    const updated = await run(["ticket", "update", "1", "--milestone", ""], place);
    expect(updated.stdout).toContain("milestone -\n");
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
    await run(
      ["ticket", "create", "--title", "Second", "--tag", "b", "--tag", "a", "--depends-on", "1"],
      place,
    );
    await run(
      ["ticket", "create", "--title", "Third", "--assignee", "ada", "--depends-on", "1"],
      place,
    );
    const shown2 = (await run(["ticket", "show", "2"], place)).stdout;
    expect(shown2).toContain("ticket 2: Second\n");
    expect(shown2).toContain("tags      a, b\n");
    expect(shown2).toContain("depends   1\n");
    expect((await run(["ticket", "list"], place)).stdout).toBe(
      "1  To do  First  [cli]\n2  To do  Second  [a, b]\n3  To do  Third  @ada\n",
    );
    const updated = await run(["ticket", "update", "3", "--assignee", ""], place);
    expect(updated.stdout).toContain("ticket 3: Third\n");
    expect(updated.stdout).toContain("assignee  -\n");
    expect(updated.stdout).toContain("depends   1\n");
    expect((await run(["ticket", "delete", "1"], place)).stdout).toBe(
      "deleted ticket 1: First\n2 tickets lost a dependency: 2, 3\n",
    );
    expect((await run(["ticket", "delete", "2"], place)).stdout).toBe(
      "deleted ticket 2: Second\nno ticket lost a dependency\n",
    );
  });

  test("an empty list says so", async () => {
    const place = await newProject();
    expect((await run(["ticket", "list"], place)).stdout).toBe("no tickets\n");
  });

  test("list aligns id and status columns across widths", async () => {
    const place = await newProject();
    await run(["ticket", "create", "--title", "First", "--status", "Done"], place);
    await run(["ticket", "create", "--title", "Second", "--status", "To do"], place);
    for (let i = 3; i <= 9; i++) {
      await run(["ticket", "create", "--title", `Temp ${i}`], place);
    }
    await run(["ticket", "create", "--title", "Tenth", "--status", "In progress"], place);
    for (let i = 3; i <= 9; i++) {
      await run(["ticket", "delete", String(i)], place);
    }
    expect((await run(["ticket", "list"], place)).stdout).toBe(
      " 1  Done         First\n 2  To do        Second\n10  In progress  Tenth\n",
    );
  });

  test("delete uses singular and plural for tickets that lost a dependency", async () => {
    const place = await newProject();
    ok(await run(["ticket", "create", "--title", "First", "--json"], place));
    ok(await run(["ticket", "create", "--title", "Second", "--depends-on", "1", "--json"], place));
    ok(await run(["ticket", "create", "--title", "Third", "--depends-on", "2", "--json"], place));
    ok(await run(["ticket", "create", "--title", "Fourth", "--depends-on", "2", "--json"], place));
    expect((await run(["ticket", "delete", "1"], place)).stdout).toBe(
      "deleted ticket 1: First\n1 ticket lost a dependency: 2\n",
    );
    expect((await run(["ticket", "delete", "2"], place)).stdout).toBe(
      "deleted ticket 2: Second\n2 tickets lost a dependency: 3, 4\n",
    );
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

type Row = ErrorRow<"none">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const ERROR_ROWS: readonly Row[] = [
  ...["0", "0-3", "80-40", "abc", "3-x", ""].map(
    (range): Row => ({
      name: `show: --lines ${JSON.stringify(range)}, before any project opens`,
      argv: () => ["ticket", "show", "1", "--lines", range],
      code: "usage",
      flag: "--lines",
      place: "none",
    }),
  ),
  {
    name: "show: --lines of a ticket with no description",
    argv: () => ["ticket", "show", "1", "--lines", "1-2"],
    code: "validation",
    rule: "line-range",
  },
  // Command-specific check() usage rules
  {
    name: "show: no ticket has that title",
    argv: () => ["ticket", "show", "abc"],
    code: "not-found",
  },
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
    name: "update: only --if-match",
    argv: (etag) => ["ticket", "update", "1", "--if-match", etag],
    code: "usage",
  },
  {
    name: "delete: bad id",
    argv: () => ["ticket", "delete", "0"],
    code: "usage",
    argument: "id",
  },
  {
    name: "delete: bad id with no project",
    argv: () => ["ticket", "delete", "1.5"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  {
    name: "create: bad --depends-on",
    argv: () => ["ticket", "create", "--title", "T", "--depends-on", "1,abc"],
    code: "usage",
    flag: "--depends-on",
  },
  {
    name: "create: bad --depends-on with no project",
    argv: () => ["ticket", "create", "--title", "T", "--depends-on", "x"],
    code: "usage",
    flag: "--depends-on",
    place: "none",
  },
  {
    name: "update: bad --depends-on",
    argv: () => ["ticket", "update", "1", "--depends-on", "2,abc"],
    code: "usage",
    flag: "--depends-on",
  },
  {
    name: "update: bad --add-dep",
    argv: () => ["ticket", "update", "1", "--add-dep", "2,3"],
    code: "usage",
    flag: "--add-dep",
  },
  {
    name: "update: bad --add-dep with no project",
    argv: () => ["ticket", "update", "1", "--add-dep", "x"],
    code: "usage",
    flag: "--add-dep",
    place: "none",
  },
  {
    name: "update: bad --remove-dep",
    argv: () => ["ticket", "update", "1", "--remove-dep", "0"],
    code: "usage",
    flag: "--remove-dep",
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

  // Not found
  { name: "show: no such ticket", argv: () => ["ticket", "show", "99"], code: "not-found" },
  {
    name: "update: no such ticket",
    argv: () => ["ticket", "update", "99", "--title", "T"],
    code: "not-found",
  },
  {
    name: "update: no such ticket, with --status",
    argv: () => ["ticket", "update", "99", "--status", "Done"],
    code: "not-found",
  },
  {
    name: "update: no such ticket, with --milestone",
    argv: () => ["ticket", "update", "99", "--milestone", "Alpha"],
    code: "not-found",
  },
  { name: "delete: no such ticket", argv: () => ["ticket", "delete", "99"], code: "not-found" },
  {
    name: "move: no such ticket",
    argv: () => ["ticket", "move", "99", "--top"],
    code: "not-found",
  },

  // Validation
  {
    name: "create: invalid title",
    argv: () => ["ticket", "create", "--title", "  "],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "create: invalid tag",
    argv: () => ["ticket", "create", "--title", "T", "--tag", " "],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "create: invalid assignee",
    argv: () => ["ticket", "create", "--title", "T", "--assignee", " "],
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
    name: "create: unknown status",
    argv: () => ["ticket", "create", "--title", "T", "--status", "Someday"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "create: unknown milestone",
    argv: () => ["ticket", "create", "--title", "T", "--milestone", "Someday"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "create: unknown dependency",
    argv: () => ["ticket", "create", "--title", "T", "--depends-on", "1,99"],
    code: "validation",
    rule: "unknown-dependency",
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
    name: "update: invalid title",
    argv: () => ["ticket", "update", "1", "--title", " "],
    code: "validation",
    rule: "ticket-title",
  },
  {
    name: "update: invalid tag to add",
    argv: () => ["ticket", "update", "1", "--add-tag", ""],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "update: invalid tag to remove",
    argv: () => ["ticket", "update", "1", "--remove-tag", "a\nb"],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "update: invalid assignee",
    argv: () => ["ticket", "update", "1", "--assignee", "\t"],
    code: "validation",
    rule: "assignee",
  },
  {
    name: "update: --if-match of the wrong form",
    argv: () => ["ticket", "update", "1", "--title", "T", "--if-match", "abc"],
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
    name: "update: unknown status",
    argv: () => ["ticket", "update", "1", "--status", "Someday"],
    code: "validation",
    rule: "unknown-status",
  },
  {
    name: "update: unknown milestone",
    argv: () => ["ticket", "update", "1", "--milestone", "Someday"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "update: --depends-on unknown ticket",
    argv: () => ["ticket", "update", "1", "--depends-on", "99"],
    code: "validation",
    rule: "unknown-dependency",
  },
  {
    name: "update: --add-dep unknown ticket",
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
    name: "update: another etag, with an unknown milestone",
    argv: (etag) => [
      "ticket",
      "update",
      "1",
      "--milestone",
      "Someday",
      "--if-match",
      otherEtag(etag),
    ],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "move: --before unknown ticket",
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

  // Conflict
  {
    name: "update: another etag",
    argv: (etag) => ["ticket", "update", "1", "--title", "T", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with --status",
    argv: (etag) => ["ticket", "update", "1", "--status", "Done", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with --depends-on",
    argv: (etag) => ["ticket", "update", "1", "--depends-on", "", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, before the cycle it would make",
    argv: (etag) => ["ticket", "update", "1", "--add-dep", "2", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with --milestone",
    argv: (etag) => [
      "ticket",
      "update",
      "1",
      "--milestone",
      "alpha",
      "--if-match",
      otherEtag(etag),
    ],
    code: "conflict",
  },
];

describe("a line range", () => {
  async function withDescription(): Promise<Place> {
    const place = await newProject();
    ok(
      await run(
        ["ticket", "create", "--title", "Ranges", "--description", "-", "--json"],
        place,
        "first\nsecond\nthird\nfourth",
      ),
    );
    return place;
  }

  test("JSON holds those lines of the description and says which, of how many", async () => {
    const place = await withDescription();
    const whole = ok(await run(["ticket", "show", "1", "--json"], place));
    expect(ok(await run(["ticket", "show", "1", "--lines", "2-3", "--json"], place))).toEqual({
      ...(whole as object),
      description: "second\nthird",
      lines: { from: 2, to: 3, total: 4 },
    });
    expect(ok(await run(["ticket", "show", "1", "--lines", "4", "--json"], place))).toMatchObject({
      description: "fourth",
      lines: { from: 4, to: 4, total: 4 },
    });
    expect(ok(await run(["ticket", "show", "1", "--lines", "3-", "--json"], place))).toMatchObject({
      description: "third\nfourth",
      lines: { from: 3, to: 4, total: 4 },
    });
    expect(whole).not.toHaveProperty("lines");
  });

  test("text keeps the fields, then says which lines and shows them", async () => {
    const place = await withDescription();
    const text = (await run(["ticket", "show", "1", "--lines", "2-3"], place)).stdout;
    expect(text).toStartWith("ticket 1: Ranges\nstatus ");
    expect(text).toEndWith("\n\nlines 2-3 of 4\nsecond\nthird\n");
    expect(text).not.toContain("first");
  });

  test("a range past the end stops at the last line", async () => {
    const place = await withDescription();
    expect(
      ok(await run(["ticket", "show", "1", "--lines", "3-99", "--json"], place)),
    ).toMatchObject({ description: "third\nfourth", lines: { from: 3, to: 4, total: 4 } });
  });

  test("a start past the end fails with the description's line count", async () => {
    const place = await withDescription();
    const result = await run(["ticket", "show", "1", "--lines", "5", "--json"], place);
    expect(result.exitCode).toBe(1);
    expect(oneDocument(result.stderr)).toMatchObject({
      error: { code: "validation", details: { rule: "line-range", total: 4 } },
    });
  });
});

describe("every error path", () => {
  let project: Place;
  let etag: string;
  let none: Place;

  beforeAll(async () => {
    project = await newProject();
    ok(await run(["milestone", "create", "Alpha", "--json"], project));
    ok(await run(["ticket", "create", "--title", "Kept", "--json"], project));
    ok(
      await run(["ticket", "create", "--title", "Second", "--depends-on", "1", "--json"], project),
    );
    etag = (ok(await run(["ticket", "show", "1", "--json"], project)) as { etag: string }).etag;
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project, etag);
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
      ["ticket", "update", "1", "--title", "T", "--if-match", "ZZMARKER"],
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
