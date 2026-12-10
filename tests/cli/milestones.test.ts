import { beforeAll, describe, expect, test } from "bun:test";
import { createPlan } from "../../src/service/plans.ts";
import {
  type ErrorRow,
  expectErrorRow,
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
    expect(ok(await run(["milestone", "list", "--json"], place))).toMatchObject([
      { id: 1, name: "Alpha", date: "2026-12-01", position: 0, tickets: 2, complete: 1 },
      { id: 2, name: "Beta", date: null, position: 1, tickets: 1, complete: 0 },
      { id: 3, name: "Gamma", date: null, position: 2, tickets: 0, complete: 0 },
    ]);
    expect(ok(await run(["milestone", "list", "--json"], await newProject()))).toEqual([]);
  });

  test("show and create", async () => {
    const place = await planned();
    expect(stable(ok(await run(["milestone", "show", "ALPHA", "--json"], place)))).toEqual({
      id: 1,
      name: "Alpha",
      date: "2026-12-01",
      description: null,
      position: 0,
      tickets: 2,
      complete: 1,
      etag: "<etag>",
    });
    const created = ok(
      await run(["milestone", "create", "Delta", "--date", "2027-02-28", "--json"], place),
    );
    expect(created).toMatchObject({
      id: 4,
      name: "Delta",
      date: "2027-02-28",
      description: null,
      position: 3,
      tickets: 0,
      complete: 0,
    });
    const undated = ok(
      await run(["milestone", "create", "Epsilon", "--date", "", "--json"], place),
    );
    expect(undated).toMatchObject({ name: "Epsilon", date: null, position: 4 });
  });

  test("rename gives every ticket in the milestone a new etag and lists them", async () => {
    const place = await planned();
    const before = await tickets(place);
    const rename = ok(await run(["milestone", "rename", "1", "Launch", "--json"], place));
    expect(rename).toMatchObject({
      previousName: "Alpha",
      milestone: { id: 1, name: "Launch", date: "2026-12-01", tickets: 2, complete: 1 },
      changedTicketIds: [1, 3],
      changedPlanIds: [],
    });
    const after = await tickets(place);
    expect(after.map((t) => t.milestone)).toEqual(["Launch", "Beta", "Launch"]);
    expect(after.map((t, n) => t.etag !== before[n]?.etag)).toEqual([true, false, true]);
    const same = ok(await run(["milestone", "rename", "1", "Launch", "--json"], place));
    expect(same).toMatchObject({ previousName: "Launch", changedTicketIds: [] });
    expect(await tickets(place)).toEqual(after);
  });

  test('date sets the date, and "" clears it; the tickets do not change', async () => {
    const place = await planned();
    const before = await tickets(place);
    const dated = ok(await run(["milestone", "date", "2", "2028-02-29", "--json"], place));
    expect(dated).toMatchObject({ id: 2, name: "Beta", date: "2028-02-29" });
    const cleared = ok(await run(["milestone", "date", "1", "", "--json"], place));
    expect(cleared).toMatchObject({ name: "Alpha", date: null });
    expect(await tickets(place)).toEqual(before);
  });

  test('describe sets the description from the argument or stdin, and "" clears it; the tickets do not change', async () => {
    const place = await planned();
    const before = await tickets(place);
    const loaded = await shown(place, "Beta");
    const described = ok(
      await run(["milestone", "describe", "2", "# Goal\n\nShip **it**.", "--json"], place),
    ) as Milestone & { description: string | null };
    expect(described).toMatchObject({ name: "Beta", description: "# Goal\n\nShip **it**." });
    expect(described.etag).not.toBe(loaded.etag);
    const piped = ok(
      await run(["milestone", "describe", "2", "-", "--json"], place, "From\nstdin\n"),
    );
    expect(piped).toMatchObject({ description: "From\nstdin\n" });
    expect(await shown(place, "beta")).toMatchObject({ description: "From\nstdin\n" });
    const cleared = ok(await run(["milestone", "describe", "2", "", "--json"], place));
    expect(cleared).toMatchObject({ description: null });
    expect(await tickets(place)).toEqual(before);
  });

  test("describe's help says its description argument reads stdin", async () => {
    const help = await run(["milestone", "describe", "--help"], await newProject());
    expect(help.stdout).toContain(
      `<description>  the new description; "" clears it ("-" reads stdin)`,
    );
    const json = ok(await run(["milestone", "describe", "--help", "--json"], await newProject()));
    expect(json).toMatchObject({ args: [{ name: "id" }, { name: "description", body: true }] });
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

  test("describe takes --if-match; a stale one is a conflict that writes nothing", async () => {
    const place = await planned();
    const loaded = await shown(place, "Alpha");
    const described = ok(
      await run(["milestone", "describe", "1", "Kept", "--if-match", loaded.etag, "--json"], place),
    ) as Milestone;
    const refused = await run(
      ["milestone", "describe", "1", "Lost", "--if-match", loaded.etag, "--json"],
      place,
    );
    expect(refused.exitCode).toBe(1);
    expect(JSON.parse(refused.stderr).error).toMatchObject({
      code: "conflict",
      details: { id: described.id, ifEtag: loaded.etag, etag: described.etag },
    });
    expect(await shown(place, "Alpha")).toMatchObject({ description: "Kept" });
  });

  test("rename and date take --if-match; each gives a new etag, and a stale one is a conflict that writes nothing", async () => {
    const place = await planned();
    const loaded = await shown(place, "Alpha");
    const renamed = ok(
      await run(["milestone", "rename", "1", "Launch", "--if-match", loaded.etag, "--json"], place),
    ) as { milestone: Milestone };
    expect(renamed.milestone.etag).not.toBe(loaded.etag);
    const dated = ok(
      await run(
        ["milestone", "date", "1", "2027-01-01", "--if-match", renamed.milestone.etag, "--json"],
        place,
      ),
    ) as Milestone;
    expect(dated.etag).not.toBe(renamed.milestone.etag);

    const milestones = ok(await run(["milestone", "list", "--json"], place));
    const before = await tickets(place);
    for (const argv of [
      ["milestone", "rename", "1", "Later", "--if-match", loaded.etag],
      ["milestone", "date", "1", "", "--if-match", loaded.etag],
      ["milestone", "rename", "1", "Launch", "--if-match", loaded.etag],
    ]) {
      const refused = await run([...argv, "--json"], place);
      expect({ exitCode: refused.exitCode, stdout: refused.stdout }).toEqual({
        exitCode: 1,
        stdout: "",
      });
      expect(JSON.parse(refused.stderr)).toMatchObject({
        error: {
          code: "conflict",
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
    const moved = ok(await run(["milestone", "move", "3", "--before", "ALPHA", "--json"], place));
    expect(moved).toMatchObject([
      { id: 3, name: "Gamma", position: 0 },
      { id: 1, name: "Alpha", position: 1 },
      { id: 2, name: "Beta", position: 2 },
    ]);
    ok(await run(["milestone", "move", "3", "--after", "Beta", "--json"], place));
    expect(await names(place)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(await tickets(place)).toEqual(before);
    expect(await etags()).toEqual(loaded);
  });

  test("delete clears the milestone from its tickets and changes nothing else on them", async () => {
    const place = await planned();
    const before = await tickets(place);
    const deletion = ok(await run(["milestone", "delete", "1", "--json"], place));
    expect(deletion).toMatchObject({
      deleted: { id: 1, name: "Alpha", tickets: 2, complete: 1 },
      changedTicketIds: [1, 3],
    });
    expect(deletion).not.toHaveProperty("changedPlanIds");
    const after = await tickets(place);
    expect(after.map((t) => t.milestone)).toEqual([null, "Beta", null]);
    const unchanged = (t: Ticket) => ({ ...t, milestone: null, etag: "", updated: "" });
    expect(after.map(unchanged)).toEqual(before.map(unchanged));
    expect(after.map((t, n) => t.etag !== before[n]?.etag)).toEqual([true, false, true]);
    expect(await names(place)).toEqual(["Beta", "Gamma"]);
    const empty = ok(await run(["milestone", "delete", "3", "--json"], place));
    expect(empty).toMatchObject({ changedTicketIds: [] });
  });
});

describe("the plans a milestone rename rewrites", () => {
  async function withPlans(): Promise<Place> {
    const place = await planned();
    await withHandle(place, async (project) => {
      await createPlan(project, { name: "Includes", filter: 'milestone in ("Alpha", "Beta")' });
      await createPlan(project, { name: "Other", filter: 'milestone = "Beta"' });
      await createPlan(project, { name: "Excludes", filter: 'milestone != "alpha"' });
    });
    return place;
  }

  test("rename lists them in JSON; delete leaves every plan as it was", async () => {
    const place = await withPlans();
    const rename = ok(await run(["milestone", "rename", "1", "Launch", "--json"], place));
    expect(rename).toMatchObject({
      previousName: "Alpha",
      milestone: { id: 1, name: "Launch" },
      changedTicketIds: [1, 3],
      changedPlanIds: [1, 3],
    });
    const before = ok(await run(["plan", "list", "--json"], place));
    ok(await run(["milestone", "delete", "2", "--json"], place));
    const after = ok(await run(["plan", "list", "--json"], place)) as { etag: string }[];
    expect(after.map((plan) => plan.etag)).toEqual(
      (before as { etag: string }[]).map((plan) => plan.etag),
    );
    expect(after).toMatchObject([
      { name: "Excludes", filter: 'milestone != "Launch"', missing: [] },
      { name: "Includes", missing: [{ field: "milestone", value: "Beta" }] },
      { name: "Other", missing: [{ field: "milestone", value: "Beta" }] },
    ]);
  });

  test("rename lists them in text", async () => {
    const place = await withPlans();
    expect((await run(["milestone", "rename", "1", "Launch"], place)).stdout).toBe(
      "renamed milestone Alpha to Launch\n2 tickets changed: 1, 3\n2 plans changed: 1, 3\n",
    );
    expect((await run(["milestone", "delete", "2"], place)).stdout).toBe(
      "deleted milestone Beta\n1 ticket changed: 2\n",
    );
  });
});

describe("human-readable output", () => {
  test("list, show, create, rename, date, move and delete", async () => {
    const place = await planned();
    expect((await run(["milestone", "list"], place)).stdout).toMatchInlineSnapshot(`
      "1  Alpha  2026-12-01  1/2
      2  Beta   -           0/1
      3  Gamma  -           0/0
      "
    `);
    expect(
      stableText((await run(["milestone", "show", "alpha"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "milestone Alpha
      id        1
      date      2026-12-01
      tickets   2, 1 complete
      etag      <etag>
      "
    `);
    expect(
      stableText((await run(["milestone", "show", "3"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "milestone Gamma
      id        3
      date      -
      tickets   0, 0 complete
      etag      <etag>
      "
    `);
    expect(
      (await run(["milestone", "create", "Delta", "--date", "2027-01-15"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created milestone 4: Delta (2027-01-15)
      "
    `);
    expect((await run(["milestone", "create", "Epsilon"], place)).stdout).toMatchInlineSnapshot(`
      "created milestone 5: Epsilon
      "
    `);
    expect(
      (await run(["milestone", "rename", "1", "Launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed milestone Alpha to Launch
      2 tickets changed: 1, 3
      no plan changed
      "
    `);
    expect(
      (await run(["milestone", "rename", "1", "Launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Launch already has that name: no change
      "
    `);
    expect((await run(["milestone", "rename", "3", "Later"], place)).stdout).toMatchInlineSnapshot(`
      "renamed milestone Gamma to Later
      no ticket changed
      no plan changed
      "
    `);
    expect(
      (await run(["milestone", "date", "2", "2027-03-01"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Beta is dated 2027-03-01
      "
    `);
    expect((await run(["milestone", "date", "1", ""], place)).stdout).toMatchInlineSnapshot(`
      "milestone Launch has no date
      "
    `);
    expect(
      (await run(["milestone", "describe", "1", "Why\n\n- this"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "milestone Launch has a description
      "
    `);
    expect(
      stableText((await run(["milestone", "show", "Launch"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "milestone Launch
      id        1
      date      -
      tickets   2, 1 complete
      etag      <etag>

      Why

      - this
      "
    `);
    expect((await run(["milestone", "describe", "1", ""], place)).stdout).toMatchInlineSnapshot(`
      "milestone Launch has no description
      "
    `);
    expect(
      (await run(["milestone", "move", "5", "--before", "launch"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "5  Epsilon  -           0/0
      1  Launch   -           1/2
      2  Beta     2027-03-01  0/1
      3  Later    -           0/0
      4  Delta    2027-01-15  0/0
      "
    `);
    expect((await run(["milestone", "delete", "2"], place)).stdout).toMatchInlineSnapshot(`
      "deleted milestone Beta
      1 ticket changed: 2
      "
    `);
    expect((await run(["milestone", "list"], await newProject())).stdout).toBe("no milestones\n");
  });

  test("list right-aligns the ids to the widest", async () => {
    const place = await newProject();
    for (let n = 1; n <= 10; n++) ok(await run(["milestone", "create", `M${n}`, "--json"], place));
    const lines = (await run(["milestone", "list"], place)).stdout.split("\n");
    expect([lines[0], lines[9]]).toEqual([" 1  M1   -  0/0", "10  M10  -  0/0"]);
  });
});

type Row = ErrorRow<"none">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const EDITS: readonly string[][] = [
  ["milestone", "rename", "<id>", "Next"],
  ["milestone", "date", "<id>", "2027-01-01"],
  ["milestone", "describe", "<id>", "Why"],
  ["milestone", "move", "<id>", "--before", "Beta"],
  ["milestone", "delete", "<id>"],
];

const withId = (line: readonly string[], id: string) =>
  line.map((part) => (part === "<id>" ? id : part));

const ERROR_ROWS: readonly Row[] = [
  // Command-specific check() usage rules
  ...EDITS.flatMap((line): Row[] => [
    {
      name: `${line[1]}: a name for the id`,
      argv: () => withId(line, "Alpha"),
      code: "usage",
      argument: "id",
    },
    {
      name: `${line[1]}: a name for the id with no project`,
      argv: () => withId(line, "Alpha"),
      code: "usage",
      argument: "id",
      place: "none",
    },
  ]),
  {
    name: "rename: id 0",
    argv: () => ["milestone", "rename", "0", "Next"],
    code: "usage",
    argument: "id",
  },
  {
    name: "delete: a decimal id",
    argv: () => ["milestone", "delete", "1.0"],
    code: "usage",
    argument: "id",
  },
  {
    name: "delete: an id with a leading zero",
    argv: () => ["milestone", "delete", "01"],
    code: "usage",
    argument: "id",
  },
  { name: "move: no place", argv: () => ["milestone", "move", "1"], code: "usage" },
  {
    name: "move: no place with no project",
    argv: () => ["milestone", "move", "1"],
    code: "usage",
    place: "none",
  },
  {
    name: "move: --before and --after",
    argv: () => ["milestone", "move", "1", "--before", "Beta", "--after", "Beta"],
    code: "usage",
  },

  // Not found
  {
    name: "show: no milestone of that name",
    argv: () => ["milestone", "show", "Nope"],
    code: "not-found",
  },
  {
    name: "show: no milestone of that id",
    argv: () => ["milestone", "show", "9"],
    code: "not-found",
  },
  ...EDITS.map(
    (line): Row => ({
      name: `${line[1]}: no milestone of that id`,
      argv: () => withId(line, "9"),
      code: "not-found",
    }),
  ),

  // Validation
  {
    name: "create: invalid name",
    argv: () => ["milestone", "create", " "],
    code: "validation",
    rule: "milestone-name",
  },
  {
    name: "rename: invalid name",
    argv: () => ["milestone", "rename", "1", ""],
    code: "validation",
    rule: "milestone-name",
  },
  {
    name: "create: invalid --date",
    argv: () => ["milestone", "create", "Delta", "--date", "2026-02-30"],
    code: "validation",
    rule: "milestone-date",
  },
  {
    name: "date: invalid date",
    argv: () => ["milestone", "date", "1", "2027-04-31"],
    code: "validation",
    rule: "milestone-date",
  },
  {
    name: "rename: malformed etag",
    argv: () => ["milestone", "rename", "1", "Launch", "--if-match", "abc"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "date: malformed etag",
    argv: () => ["milestone", "date", "1", "", "--if-match", "abcdefg"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "describe: malformed --if-match",
    argv: () => ["milestone", "describe", "1", "Why", "--if-match", "x"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "move: next to a milestone that does not exist",
    argv: () => ["milestone", "move", "1", "--after", "Nope"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "move: next to itself",
    argv: () => ["milestone", "move", "1", "--before", "alpha"],
    code: "validation",
    rule: "same-milestone",
  },

  // Name taken
  {
    name: "create: a name in use, in another case",
    argv: () => ["milestone", "create", "beta"],
    code: "name-taken",
  },
  {
    name: "rename: to a name in use",
    argv: () => ["milestone", "rename", "1", "GAMMA"],
    code: "name-taken",
  },

  // Conflict
  {
    name: "rename: another etag",
    argv: (etag) => ["milestone", "rename", "1", "Launch", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag, to the name it has",
    argv: (etag) => ["milestone", "rename", "1", "Alpha", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag, to a name in use",
    argv: (etag) => ["milestone", "rename", "1", "Gamma", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "date: another etag",
    argv: (etag) => ["milestone", "date", "1", "2027-01-01", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "date: another etag, to the date it has",
    argv: (etag) => ["milestone", "date", "1", "2026-12-01", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
];

describe("every error path", () => {
  let project: Place;
  let none: Place;
  let milestones: unknown;
  let before: Ticket[];
  let etag: string;

  beforeAll(async () => {
    project = await planned();
    etag = (await shown(project, "Alpha")).etag;
    milestones = ok(await run(["milestone", "list", "--json"], project));
    before = await tickets(project);
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project, etag);
  });

  test("leave the milestones and tickets as they were", async () => {
    expect(ok(await run(["milestone", "list", "--json"], project))).toEqual(milestones);
    expect(await tickets(project)).toEqual(before);
  });
});

describe("addressing a milestone", () => {
  async function failure(place: Place, argv: string[]) {
    const result = await run([...argv, "--json"], place);
    return (JSON.parse(result.stderr) as { error: unknown }).error;
  }

  test("show takes the id, or the name ignoring case; a name of digits keeps its quotes", async () => {
    const place = await planned();
    const byName = ok(await run(["milestone", "show", "bEtA", "--json"], place));
    expect(ok(await run(["milestone", "show", "2", "--json"], place))).toEqual(byName);
    expect(byName).toMatchObject({ id: 2, name: "Beta" });
    ok(await run(["milestone", "create", "2026", "--json"], place));
    expect(ok(await run(["milestone", "show", '"2026"', "--json"], place))).toMatchObject({
      id: 4,
      name: "2026",
    });
    expect(await failure(place, ["milestone", "show", "2026"])).toEqual({
      code: "not-found",
      message: "milestone 2026 does not exist",
      details: { id: 2026 },
    });
  });

  test("an unknown id or name says which, and a name given for an id is not echoed", async () => {
    const place = await planned();
    expect(await failure(place, ["milestone", "delete", "9"])).toEqual({
      code: "not-found",
      message: "milestone 9 does not exist",
      details: { id: 9 },
    });
    expect(await failure(place, ["milestone", "show", "Nope"])).toEqual({
      code: "not-found",
      message: 'no milestone is named "Nope"; the milestones: Alpha, Beta, Gamma',
      details: { name: "Nope", milestones: ["Alpha", "Beta", "Gamma"] },
    });
    const refused = await run(["milestone", "rename", "ZZMARKER", "Next", "--json"], place);
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr).not.toContain("ZZMARKER");
    const { error } = JSON.parse(refused.stderr) as { error: { message: string } };
    expect(error).toMatchObject({ code: "usage", details: { argument: "id" } });
    expect(error.message).toStartWith("<id> is a milestone id, a positive whole number;");
  });
});

describe("milestone names", () => {
  test("a bad new name never reaches an error message", async () => {
    const place = await planned();
    for (const argv of [
      ["milestone", "create", "ZZMARKER\x07"],
      ["milestone", "rename", "1", "ZZMARKER\x07"],
      ["milestone", "create", "Delta", "--date", "ZZMARKER"],
      ["milestone", "date", "1", "ZZMARKER"],
    ]) {
      for (const json of [[], ["--json"]]) {
        const result = await run([...argv, ...json], place);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).not.toContain("ZZMARKER");
      }
    }
  });
});
