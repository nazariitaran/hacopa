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

interface Milestone {
  readonly name: string;
}

interface Ticket {
  readonly id: number;
  readonly milestone: string | null;
  readonly etag: string;
  readonly updated: string;
}

async function names(place: Place): Promise<string[]> {
  return (ok(await run(["milestone", "list", "--json"], place)) as Milestone[]).map((m) => m.name);
}

async function tickets(place: Place): Promise<Ticket[]> {
  return ok(await run(["ticket", "list", "--json"], place)) as Ticket[];
}

/** Alpha dated 2026-12-01 holding tickets 1 (Done) and 3, Beta holding 2, Gamma holding none. */
async function planned(): Promise<Place> {
  const place = await newProject();
  ok(await run(["milestone", "create", "Alpha", "--date", "2026-12-01", "--json"], place));
  ok(await run(["milestone", "create", "Beta", "--json"], place));
  ok(await run(["milestone", "create", "Gamma", "--json"], place));
  for (const flags of [
    ["--milestone", "alpha", "--status", "Done"],
    ["--milestone", "BETA"],
    ["--milestone", "Alpha"],
  ]) {
    ok(await run(["ticket", "create", "--title", "T", ...flags, "--json"], place));
  }
  return place;
}

describe("the JSON contract", () => {
  test("list returns each milestone in order with its date and ticket counts", async () => {
    const place = await planned();
    expect(ok(await run(["milestone", "list", "--json"], place))).toMatchInlineSnapshot(`
      [
        {
          "complete": 1,
          "date": "2026-12-01",
          "id": 1,
          "name": "Alpha",
          "position": 0,
          "tickets": 2,
        },
        {
          "complete": 0,
          "date": null,
          "id": 2,
          "name": "Beta",
          "position": 1,
          "tickets": 1,
        },
        {
          "complete": 0,
          "date": null,
          "id": 3,
          "name": "Gamma",
          "position": 2,
          "tickets": 0,
        },
      ]
    `);
    expect(ok(await run(["milestone", "list", "--json"], await newProject()))).toEqual([]);
  });

  test("show and create", async () => {
    const place = await planned();
    expect(ok(await run(["milestone", "show", "ALPHA", "--json"], place))).toMatchInlineSnapshot(`
      {
        "complete": 1,
        "date": "2026-12-01",
        "id": 1,
        "name": "Alpha",
        "position": 0,
        "tickets": 2,
      }
    `);
    const created = ok(
      await run(["milestone", "create", "Delta", "--date", "2027-02-28", "--json"], place),
    );
    expect(created).toMatchInlineSnapshot(`
      {
        "complete": 0,
        "date": "2027-02-28",
        "id": 4,
        "name": "Delta",
        "position": 3,
        "tickets": 0,
      }
    `);
    const undated = ok(
      await run(["milestone", "create", "Epsilon", "--date", "", "--json"], place),
    );
    expect(undated).toMatchObject({ name: "Epsilon", date: null, position: 4 });
  });

  test("rename gives every ticket in the milestone a new etag and lists them", async () => {
    const place = await planned();
    const before = await tickets(place);
    const rename = ok(await run(["milestone", "rename", "alpha", "Launch", "--json"], place));
    expect(rename).toMatchInlineSnapshot(`
      {
        "changedTicketIds": [
          1,
          3,
        ],
        "milestone": {
          "complete": 1,
          "date": "2026-12-01",
          "id": 1,
          "name": "Launch",
          "position": 0,
          "tickets": 2,
        },
        "previousName": "Alpha",
      }
    `);
    const after = await tickets(place);
    expect(after.map((t) => t.milestone)).toEqual(["Launch", "Beta", "Launch"]);
    expect(after.map((t, n) => t.etag !== before[n]?.etag)).toEqual([true, false, true]);
    const same = ok(await run(["milestone", "rename", "launch", "Launch", "--json"], place));
    expect(same).toMatchObject({ previousName: "Launch", changedTicketIds: [] });
    expect(await tickets(place)).toEqual(after);
  });

  test('date sets the date, and "" clears it; the tickets do not change', async () => {
    const place = await planned();
    const before = await tickets(place);
    const dated = ok(await run(["milestone", "date", "beta", "2028-02-29", "--json"], place));
    expect(dated).toMatchInlineSnapshot(`
      {
        "complete": 0,
        "date": "2028-02-29",
        "id": 2,
        "name": "Beta",
        "position": 1,
        "tickets": 1,
      }
    `);
    const cleared = ok(await run(["milestone", "date", "Alpha", "", "--json"], place));
    expect(cleared).toMatchObject({ name: "Alpha", date: null });
    expect(await tickets(place)).toEqual(before);
  });

  test("move places a milestone before or after another and returns the new order", async () => {
    const place = await planned();
    const before = await tickets(place);
    const moved = ok(
      await run(["milestone", "move", "gamma", "--before", "ALPHA", "--json"], place),
    );
    expect(moved).toMatchInlineSnapshot(`
      [
        {
          "complete": 0,
          "date": null,
          "id": 3,
          "name": "Gamma",
          "position": 0,
          "tickets": 0,
        },
        {
          "complete": 1,
          "date": "2026-12-01",
          "id": 1,
          "name": "Alpha",
          "position": 1,
          "tickets": 2,
        },
        {
          "complete": 0,
          "date": null,
          "id": 2,
          "name": "Beta",
          "position": 2,
          "tickets": 1,
        },
      ]
    `);
    ok(await run(["milestone", "move", "Gamma", "--after", "Beta", "--json"], place));
    expect(await names(place)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(await tickets(place)).toEqual(before);
  });

  test("delete clears the milestone from its tickets and changes nothing else on them", async () => {
    const place = await planned();
    const before = await tickets(place);
    const deletion = ok(await run(["milestone", "delete", "ALPHA", "--json"], place));
    expect(deletion).toMatchInlineSnapshot(`
      {
        "changedTicketIds": [
          1,
          3,
        ],
        "deleted": {
          "complete": 1,
          "date": "2026-12-01",
          "id": 1,
          "name": "Alpha",
          "position": 0,
          "tickets": 2,
        },
      }
    `);
    const after = await tickets(place);
    expect(after.map((t) => t.milestone)).toEqual([null, "Beta", null]);
    const unchanged = (t: Ticket) => ({ ...t, milestone: null, etag: "", updated: "" });
    expect(after.map(unchanged)).toEqual(before.map(unchanged));
    expect(after.map((t, n) => t.etag !== before[n]?.etag)).toEqual([true, false, true]);
    expect(await names(place)).toEqual(["Beta", "Gamma"]);
    const empty = ok(await run(["milestone", "delete", "Gamma", "--json"], place));
    expect(empty).toMatchObject({ changedTicketIds: [] });
  });
});

describe("human-readable output", () => {
  test("list, show, create, rename, date, move and delete", async () => {
    const place = await planned();
    expect((await run(["milestone", "list"], place)).stdout).toMatchInlineSnapshot(`
      "Alpha  2026-12-01  1/2
      Beta   -           0/1
      Gamma  -           0/0
      "
    `);
    expect((await run(["milestone", "show", "alpha"], place)).stdout).toMatchInlineSnapshot(`
      "milestone Alpha
      date      2026-12-01
      tickets   2, 1 complete
      "
    `);
    expect((await run(["milestone", "show", "Gamma"], place)).stdout).toMatchInlineSnapshot(`
      "milestone Gamma
      date      -
      tickets   0, 0 complete
      "
    `);
    expect(
      (await run(["milestone", "create", "Delta", "--date", "2027-01-15"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created milestone Delta (2027-01-15)
      "
    `);
    expect((await run(["milestone", "create", "Epsilon"], place)).stdout).toMatchInlineSnapshot(`
      "created milestone Epsilon
      "
    `);
    expect(
      (await run(["milestone", "rename", "ALPHA", "Launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed milestone Alpha to Launch
      2 tickets changed: 1, 3
      "
    `);
    expect(
      (await run(["milestone", "rename", "launch", "Launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Launch already has that name: no change
      "
    `);
    expect(
      (await run(["milestone", "rename", "Gamma", "Later"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed milestone Gamma to Later
      no ticket changed
      "
    `);
    expect(
      (await run(["milestone", "date", "beta", "2027-03-01"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Beta is dated 2027-03-01
      "
    `);
    expect((await run(["milestone", "date", "Launch", ""], place)).stdout).toMatchInlineSnapshot(`
      "milestone Launch has no date
      "
    `);
    expect(
      (await run(["milestone", "move", "Epsilon", "--before", "launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "Epsilon  -           0/0
      Launch   -           1/2
      Beta     2027-03-01  0/1
      Later    -           0/0
      Delta    2027-01-15  0/0
      "
    `);
    expect((await run(["milestone", "delete", "Beta"], place)).stdout).toMatchInlineSnapshot(`
      "deleted milestone Beta
      1 ticket changed: 2
      "
    `);
    expect((await run(["milestone", "list"], await newProject())).stdout).toBe("no milestones\n");
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const LINES = [
  ["milestone", "list"],
  ["milestone", "show", "Alpha"],
  ["milestone", "create", "Delta"],
  ["milestone", "rename", "Alpha", "Launch"],
  ["milestone", "date", "Alpha", "2027-01-01"],
  ["milestone", "move", "Alpha", "--after", "Beta"],
  ["milestone", "delete", "Alpha"],
];

const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  LINES.map((line) => ({
    name: `${line.slice(0, 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const ERROR_ROWS: readonly Row[] = [
  { name: "the group alone", argv: () => ["milestone"], code: "usage" },
  { name: "unknown command", argv: () => ["milestone", "close", "Alpha"], code: "usage" },
  { name: "list: an argument", argv: () => ["milestone", "list", "Alpha"], code: "usage" },
  { name: "list: unknown flag", argv: () => ["milestone", "list", "--all"], code: "usage" },
  { name: "show: missing name", argv: () => ["milestone", "show"], code: "usage" },
  {
    name: "show: extra argument",
    argv: () => ["milestone", "show", "Alpha", "Beta"],
    code: "usage",
  },
  { name: "create: missing name", argv: () => ["milestone", "create"], code: "usage" },
  {
    name: "create: --date with no value",
    argv: () => ["milestone", "create", "Delta", "--date"],
    code: "usage",
    flag: "--date",
  },
  {
    name: "create: --date given twice",
    argv: () => ["milestone", "create", "Delta", "--date", "2027-01-01", "--date", "2027-01-02"],
    code: "usage",
    flag: "--date",
  },
  {
    name: "create: extra argument",
    argv: () => ["milestone", "create", "Delta", "Echo"],
    code: "usage",
  },
  {
    name: "rename: missing new name",
    argv: () => ["milestone", "rename", "Alpha"],
    code: "usage",
  },
  {
    name: "rename: extra argument",
    argv: () => ["milestone", "rename", "Alpha", "A", "B"],
    code: "usage",
  },
  { name: "date: missing date", argv: () => ["milestone", "date", "Alpha"], code: "usage" },
  {
    name: "date: extra argument",
    argv: () => ["milestone", "date", "Alpha", "2027-01-01", "2027-01-02"],
    code: "usage",
  },
  {
    name: "date: --date is not a flag of date",
    argv: () => ["milestone", "date", "Alpha", "--date", "2027-01-01"],
    code: "usage",
  },
  {
    name: "move: missing name",
    argv: () => ["milestone", "move", "--before", "Beta"],
    code: "usage",
  },
  { name: "move: no place", argv: () => ["milestone", "move", "Alpha"], code: "usage" },
  {
    name: "move: no place with no project",
    argv: () => ["milestone", "move", "Alpha"],
    code: "usage",
    place: "none",
  },
  {
    name: "move: --before and --after",
    argv: () => ["milestone", "move", "Alpha", "--before", "Beta", "--after", "Beta"],
    code: "usage",
  },
  {
    name: "move: --after given twice",
    argv: () => ["milestone", "move", "Alpha", "--after", "Beta", "--after", "Beta"],
    code: "usage",
    flag: "--after",
  },
  {
    name: "move: --top is not a milestone place",
    argv: () => ["milestone", "move", "Alpha", "--top"],
    code: "usage",
    flag: "--top",
  },
  { name: "delete: missing name", argv: () => ["milestone", "delete"], code: "usage" },
  {
    name: "delete: extra argument",
    argv: () => ["milestone", "delete", "Alpha", "Beta"],
    code: "usage",
  },
  {
    name: "delete: unknown flag",
    argv: () => ["milestone", "delete", "Alpha", "--force"],
    code: "usage",
  },

  ...each("no project", "no-project", "none"),

  { name: "show: no such milestone", argv: () => ["milestone", "show", "Nope"], code: "not-found" },
  {
    name: "rename: no such milestone",
    argv: () => ["milestone", "rename", "Nope", "Next"],
    code: "not-found",
  },
  {
    name: "date: no such milestone",
    argv: () => ["milestone", "date", "Nope", "2027-01-01"],
    code: "not-found",
  },
  {
    name: "move: no such milestone",
    argv: () => ["milestone", "move", "Nope", "--before", "Alpha"],
    code: "not-found",
  },
  {
    name: "delete: no such milestone",
    argv: () => ["milestone", "delete", "Nope"],
    code: "not-found",
  },

  {
    name: "create: blank name",
    argv: () => ["milestone", "create", " "],
    code: "validation",
    rule: "milestone-name",
  },
  {
    name: "create: control character in the name",
    argv: () => ["milestone", "create", "a\x1b[2J"],
    code: "validation",
    rule: "milestone-name",
  },
  {
    name: "rename: to a blank name",
    argv: () => ["milestone", "rename", "Alpha", ""],
    code: "validation",
    rule: "milestone-name",
  },
  {
    name: "rename: to a name with a newline",
    argv: () => ["milestone", "rename", "Alpha", "a\nb"],
    code: "validation",
    rule: "milestone-name",
  },
  ...["2026-02-30", "2027-02-29", "2027-13-01", "2027-1-1", "tomorrow", " 2027-01-01"].map(
    (date): Row => ({
      name: `create: --date ${JSON.stringify(date)}`,
      argv: () => ["milestone", "create", "Delta", "--date", date],
      code: "validation",
      rule: "milestone-date",
    }),
  ),
  {
    name: "date: not a real day",
    argv: () => ["milestone", "date", "Alpha", "2027-04-31"],
    code: "validation",
    rule: "milestone-date",
  },
  {
    name: "date: not a date",
    argv: () => ["milestone", "date", "Alpha", "soon"],
    code: "validation",
    rule: "milestone-date",
  },
  {
    name: "move: next to a milestone that does not exist",
    argv: () => ["milestone", "move", "Alpha", "--after", "Nope"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "move: next to itself",
    argv: () => ["milestone", "move", "Alpha", "--before", "alpha"],
    code: "validation",
    rule: "same-milestone",
  },

  {
    name: "create: a name in use, in another case",
    argv: () => ["milestone", "create", "beta"],
    code: "name-taken",
  },
  {
    name: "rename: to a name in use",
    argv: () => ["milestone", "rename", "Alpha", "GAMMA"],
    code: "name-taken",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let milestones: unknown;
  let before: Ticket[];

  beforeAll(async () => {
    project = await planned();
    milestones = ok(await run(["milestone", "list", "--json"], project));
    before = await tickets(project);
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place]);
  });

  test("leave the milestones and tickets as they were", async () => {
    expect(ok(await run(["milestone", "list", "--json"], project))).toEqual(milestones);
    expect(await tickets(project)).toEqual(before);
  });
});

describe("milestone names", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await planned();
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      for (const argv of [
        ["milestone", "create", "ZZMARKER", "--date", "2027-01-01"],
        ["milestone", "create", "ZZMARKER-bad", "--date", "ZZMARKER"],
        ["milestone", "show", "ZZMARKER"],
        ["milestone", "rename", "ZZMARKER", "ZZMARKER-next"],
        ["milestone", "rename", "ZZMARKER-none", "x"],
        ["milestone", "date", "ZZMARKER-next", ""],
        ["milestone", "move", "ZZMARKER-next", "--before", "ZZMARKER-none"],
        ["milestone", "move", "ZZMARKER-next", "--after", "Alpha"],
        ["ticket", "update", "1", "--milestone", "ZZMARKER-next"],
        ["ticket", "create", "--title", "T", "--milestone", "ZZMARKER-none"],
        ["ticket", "list", "--milestone", "ZZMARKER-next"],
        ["milestone", "list"],
        ["milestone", "delete", "ZZMARKER-next"],
      ]) {
        await run([...argv, ...extra], place);
      }
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"milestone delete"');
    expect(logged).not.toContain("ZZMARKER");
  });

  test("a bad new name never reaches an error message", async () => {
    const place = await planned();
    for (const argv of [
      ["milestone", "create", "ZZMARKER\x07"],
      ["milestone", "rename", "Alpha", "ZZMARKER\x07"],
      ["milestone", "create", "Delta", "--date", "ZZMARKER"],
      ["milestone", "date", "Alpha", "ZZMARKER"],
    ]) {
      for (const json of [[], ["--json"]]) {
        const result = await run([...argv, ...json], place);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).not.toContain("ZZMARKER");
      }
    }
  });
});
