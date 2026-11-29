import { beforeAll, describe, expect, test } from "bun:test";
import { createPlan } from "../../src/service/plans.ts";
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
  stableText,
  withHandle,
} from "./project-calls.ts";

interface Milestone {
  readonly id: number;
  readonly name: string;
  readonly etag: string;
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

async function shown(place: Place, name: string): Promise<Milestone> {
  return ok(await run(["milestone", "show", name, "--json"], place)) as Milestone;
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
    expect(stable(ok(await run(["milestone", "list", "--json"], place)))).toMatchInlineSnapshot(`
      [
        {
          "complete": 1,
          "date": "2026-12-01",
          "description": null,
          "etag": "<etag>",
          "id": 1,
          "name": "Alpha",
          "position": 0,
          "tickets": 2,
        },
        {
          "complete": 0,
          "date": null,
          "description": null,
          "etag": "<etag>",
          "id": 2,
          "name": "Beta",
          "position": 1,
          "tickets": 1,
        },
        {
          "complete": 0,
          "date": null,
          "description": null,
          "etag": "<etag>",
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
    expect(
      stable(ok(await run(["milestone", "show", "ALPHA", "--json"], place))),
    ).toMatchInlineSnapshot(`
      {
        "complete": 1,
        "date": "2026-12-01",
        "description": null,
        "etag": "<etag>",
        "id": 1,
        "name": "Alpha",
        "position": 0,
        "tickets": 2,
      }
    `);
    const created = ok(
      await run(["milestone", "create", "Delta", "--date", "2027-02-28", "--json"], place),
    );
    expect(stable(created)).toMatchInlineSnapshot(`
      {
        "complete": 0,
        "date": "2027-02-28",
        "description": null,
        "etag": "<etag>",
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
    expect(stable(rename)).toMatchInlineSnapshot(`
      {
        "changedPlanIds": [],
        "changedTicketIds": [
          1,
          3,
        ],
        "milestone": {
          "complete": 1,
          "date": "2026-12-01",
          "description": null,
          "etag": "<etag>",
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
    expect(stable(dated)).toMatchInlineSnapshot(`
      {
        "complete": 0,
        "date": "2028-02-29",
        "description": null,
        "etag": "<etag>",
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

  test('describe sets the description from the argument or stdin, and "" clears it; the tickets do not change', async () => {
    const place = await planned();
    const before = await tickets(place);
    const loaded = await shown(place, "Beta");
    const described = ok(
      await run(["milestone", "describe", "beta", "# Goal\n\nShip **it**.", "--json"], place),
    ) as Milestone & { description: string | null };
    expect(described).toMatchObject({ name: "Beta", description: "# Goal\n\nShip **it**." });
    expect(described.etag).not.toBe(loaded.etag);
    const piped = ok(
      await run(["milestone", "describe", "Beta", "-", "--json"], place, "From\nstdin\n"),
    );
    expect(piped).toMatchObject({ description: "From\nstdin\n" });
    expect(await shown(place, "beta")).toMatchObject({ description: "From\nstdin\n" });
    const cleared = ok(await run(["milestone", "describe", "Beta", "", "--json"], place));
    expect(cleared).toMatchObject({ description: null });
    expect(await tickets(place)).toEqual(before);
  });

  test("describe's help says its description argument reads stdin", async () => {
    const help = await run(["milestone", "describe", "--help"], await newProject());
    expect(help.stdout).toContain(
      `<description>  the new description; "" clears it ("-" reads stdin)`,
    );
    const json = ok(await run(["milestone", "describe", "--help", "--json"], await newProject()));
    expect(json).toMatchObject({ args: [{ name: "name" }, { name: "description", body: true }] });
  });

  test("create takes --description, from stdin with -", async () => {
    const place = await planned();
    const created = ok(
      await run(["milestone", "create", "Delta", "--description", "-", "--json"], place, "Why"),
    );
    expect(created).toMatchObject({ name: "Delta", description: "Why" });
    const empty = ok(
      await run(["milestone", "create", "Echo", "--description", "", "--json"], place),
    );
    expect(empty).toMatchObject({ name: "Echo", description: null });
  });

  test("describe takes --if-etag; a stale one is a conflict that writes nothing", async () => {
    const place = await planned();
    const loaded = await shown(place, "Alpha");
    const described = ok(
      await run(
        ["milestone", "describe", "Alpha", "Kept", "--if-etag", loaded.etag, "--json"],
        place,
      ),
    ) as Milestone;
    const refused = await run(
      ["milestone", "describe", "Alpha", "Lost", "--if-etag", loaded.etag, "--json"],
      place,
    );
    expect(refused.exitCode).toBe(1);
    expect(JSON.parse(refused.stderr).error).toMatchObject({
      code: "conflict",
      details: { id: described.id, ifEtag: loaded.etag, etag: described.etag },
    });
    expect(await shown(place, "Alpha")).toMatchObject({ description: "Kept" });
  });

  test("rename and date take --if-etag; each gives a new etag, and a stale one is a conflict that writes nothing", async () => {
    const place = await planned();
    const loaded = await shown(place, "Alpha");
    const renamed = ok(
      await run(
        ["milestone", "rename", "Alpha", "Launch", "--if-etag", loaded.etag, "--json"],
        place,
      ),
    ) as { milestone: Milestone };
    expect(renamed.milestone.etag).not.toBe(loaded.etag);
    const dated = ok(
      await run(
        [
          "milestone",
          "date",
          "Launch",
          "2027-01-01",
          "--if-etag",
          renamed.milestone.etag,
          "--json",
        ],
        place,
      ),
    ) as Milestone;
    expect(dated.etag).not.toBe(renamed.milestone.etag);

    const milestones = ok(await run(["milestone", "list", "--json"], place));
    const before = await tickets(place);
    for (const argv of [
      ["milestone", "rename", "Launch", "Later", "--if-etag", loaded.etag],
      ["milestone", "date", "Launch", "", "--if-etag", loaded.etag],
      ["milestone", "rename", "Launch", "Launch", "--if-etag", loaded.etag],
    ]) {
      const refused = await run([...argv, "--json"], place);
      expect({ exitCode: refused.exitCode, stdout: refused.stdout }).toEqual({
        exitCode: 1,
        stdout: "",
      });
      expect(JSON.parse(refused.stderr)).toEqual({
        error: {
          code: "conflict",
          message: `milestone "Launch" changed since it was loaded: its etag is ${dated.etag}, not ${loaded.etag}`,
          details: { id: dated.id, ifEtag: loaded.etag, etag: dated.etag },
        },
      });
    }
    expect(ok(await run(["milestone", "list", "--json"], place))).toEqual(milestones);
    expect(await tickets(place)).toEqual(before);
  });

  test("move places a milestone before or after another and returns the new order", async () => {
    const place = await planned();
    const before = await tickets(place);
    const etags = async () =>
      (ok(await run(["milestone", "list", "--json"], place)) as Milestone[]).map((m) => m.etag);
    const loaded = await etags();
    const moved = ok(
      await run(["milestone", "move", "gamma", "--before", "ALPHA", "--json"], place),
    );
    expect(stable(moved)).toMatchInlineSnapshot(`
      [
        {
          "complete": 0,
          "date": null,
          "description": null,
          "etag": "<etag>",
          "id": 3,
          "name": "Gamma",
          "position": 0,
          "tickets": 0,
        },
        {
          "complete": 1,
          "date": "2026-12-01",
          "description": null,
          "etag": "<etag>",
          "id": 1,
          "name": "Alpha",
          "position": 1,
          "tickets": 2,
        },
        {
          "complete": 0,
          "date": null,
          "description": null,
          "etag": "<etag>",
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
    expect(await etags()).toEqual(loaded);
  });

  test("delete clears the milestone from its tickets and changes nothing else on them", async () => {
    const place = await planned();
    const before = await tickets(place);
    const deletion = ok(await run(["milestone", "delete", "ALPHA", "--json"], place));
    expect(stable(deletion)).toMatchInlineSnapshot(`
      {
        "changedPlanIds": [],
        "changedTicketIds": [
          1,
          3,
        ],
        "deleted": {
          "complete": 1,
          "date": "2026-12-01",
          "description": null,
          "etag": "<etag>",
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

describe("the plans a milestone write changes", () => {
  async function withPlans(): Promise<Place> {
    const place = await planned();
    await withHandle(place, async (project) => {
      await createPlan(project, { name: "Includes", include: { milestones: ["Alpha", "Beta"] } });
      await createPlan(project, { name: "Other", include: { milestones: ["Beta"] } });
      await createPlan(project, { name: "Excludes", exclude: { milestones: ["Alpha"] } });
    });
    return place;
  }

  test("rename and delete list them in JSON", async () => {
    const place = await withPlans();
    const rename = ok(await run(["milestone", "rename", "alpha", "Launch", "--json"], place));
    expect(stable(rename)).toMatchInlineSnapshot(`
      {
        "changedPlanIds": [
          1,
          3,
        ],
        "changedTicketIds": [
          1,
          3,
        ],
        "milestone": {
          "complete": 1,
          "date": "2026-12-01",
          "description": null,
          "etag": "<etag>",
          "id": 1,
          "name": "Launch",
          "position": 0,
          "tickets": 2,
        },
        "previousName": "Alpha",
      }
    `);
    const deletion = ok(await run(["milestone", "delete", "Beta", "--json"], place));
    expect(stable(deletion)).toMatchInlineSnapshot(`
      {
        "changedPlanIds": [
          1,
          2,
        ],
        "changedTicketIds": [
          2,
        ],
        "deleted": {
          "complete": 0,
          "date": null,
          "description": null,
          "etag": "<etag>",
          "id": 2,
          "name": "Beta",
          "position": 1,
          "tickets": 1,
        },
      }
    `);
  });

  test("rename and delete list them in text", async () => {
    const place = await withPlans();
    expect(
      (await run(["milestone", "rename", "ALPHA", "Launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed milestone Alpha to Launch
      2 tickets changed: 1, 3
      2 plans changed: 1, 3
      "
    `);
    expect((await run(["milestone", "delete", "Beta"], place)).stdout).toMatchInlineSnapshot(`
      "deleted milestone Beta
      1 ticket changed: 2
      2 plans changed: 1, 2
      "
    `);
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
    expect(
      stableText((await run(["milestone", "show", "alpha"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "milestone Alpha
      date      2026-12-01
      tickets   2, 1 complete
      etag      <etag>
      "
    `);
    expect(
      stableText((await run(["milestone", "show", "Gamma"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "milestone Gamma
      date      -
      tickets   0, 0 complete
      etag      <etag>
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
      no plan changed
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
      no plan changed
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
      (await run(["milestone", "describe", "Launch", "Why\n\n- this"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Launch has a description
      "
    `);
    expect(
      stableText((await run(["milestone", "show", "Launch"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "milestone Launch
      date      -
      tickets   2, 1 complete
      etag      <etag>

      Why

      - this
      "
    `);
    expect(
      (await run(["milestone", "describe", "Launch", ""], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Launch has no description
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
      no plan changed
      "
    `);
    expect((await run(["milestone", "list"], await newProject())).stdout).toBe("no milestones\n");
  });

  test("a stale --if-etag on rename and date", async () => {
    const place = await planned();
    const stale = otherEtag((await shown(place, "Alpha")).etag);
    const etags = (text: string) =>
      text
        .replace(/etag is [A-Za-z0-9]{6}, not [A-Za-z0-9]{6}/, "etag is <etag>, not <stale>")
        .replace(
          /"ifEtag":"[A-Za-z0-9]{6}","etag":"[A-Za-z0-9]{6}"/,
          '"ifEtag":"<stale>","etag":"<etag>"',
        );
    const rename = await run(["milestone", "rename", "Alpha", "Launch", "--if-etag", stale], place);
    expect(etags(rename.stderr)).toMatchInlineSnapshot(`
      "hacopa: milestone "Alpha" changed since it was loaded: its etag is <etag>, not <stale>
      "
    `);
    const date = await run(["milestone", "date", "Alpha", "", "--if-etag", stale, "--json"], place);
    expect(etags(date.stderr)).toMatchInlineSnapshot(`
      "{"error":{"code":"conflict","message":"milestone \\"Alpha\\" changed since it was loaded: its etag is <etag>, not <stale>","details":{"id":1,"ifEtag":"<stale>","etag":"<etag>"}}}
      "
    `);
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const LINES = [
  ["milestone", "list"],
  ["milestone", "show", "Alpha"],
  ["milestone", "create", "Delta"],
  ["milestone", "rename", "Alpha", "Launch"],
  ["milestone", "date", "Alpha", "2027-01-01"],
  ["milestone", "describe", "Alpha", "Why"],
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
    name: "describe: missing description",
    argv: () => ["milestone", "describe", "Alpha"],
    code: "usage",
  },
  {
    name: "describe: extra argument",
    argv: () => ["milestone", "describe", "Alpha", "Why", "Not"],
    code: "usage",
  },
  {
    name: "describe: a milestone that does not exist",
    argv: () => ["milestone", "describe", "Delta", "Why"],
    code: "not-found",
  },
  {
    name: "describe: a malformed --if-etag",
    argv: () => ["milestone", "describe", "Alpha", "Why", "--if-etag", "x"],
    code: "validation",
    rule: "etag",
  },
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
    name: "rename: --if-etag with no value",
    argv: () => ["milestone", "rename", "Alpha", "Launch", "--if-etag"],
    code: "usage",
    flag: "--if-etag",
  },
  {
    name: "date: --if-etag given twice",
    argv: (etag) => ["milestone", "date", "Alpha", "", "--if-etag", etag, "--if-etag", etag],
    code: "usage",
    flag: "--if-etag",
  },
  {
    name: "move: --if-etag is not a flag of move",
    argv: (etag) => ["milestone", "move", "Alpha", "--after", "Beta", "--if-etag", etag],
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
    name: "rename: a malformed etag",
    argv: () => ["milestone", "rename", "Alpha", "Launch", "--if-etag", "abc"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "date: a malformed etag",
    argv: () => ["milestone", "date", "Alpha", "", "--if-etag", "abcdefg"],
    code: "validation",
    rule: "etag",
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

  {
    name: "rename: another etag",
    argv: (etag) => ["milestone", "rename", "Alpha", "Launch", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag, to the name it has",
    argv: (etag) => ["milestone", "rename", "Alpha", "Alpha", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag, to a name in use",
    argv: (etag) => ["milestone", "rename", "Alpha", "Gamma", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "date: another etag",
    argv: (etag) => ["milestone", "date", "Alpha", "2027-01-01", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "date: another etag, to the date it has",
    argv: (etag) => ["milestone", "date", "Alpha", "2026-12-01", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let milestones: unknown;
  let before: Ticket[];
  let etag: string;

  beforeAll(async () => {
    project = await planned();
    etag = (await shown(project, "Alpha")).etag;
    milestones = ok(await run(["milestone", "list", "--json"], project));
    before = await tickets(project);
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place], etag);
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
