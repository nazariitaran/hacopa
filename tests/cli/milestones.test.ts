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
    const rename = ok(await run(["milestone", "rename", "alpha", "Launch", "--json"], place));
    expect(rename).toMatchObject({
      previousName: "Alpha",
      milestone: { id: 1, name: "Launch", date: "2026-12-01", tickets: 2, complete: 1 },
      changedTicketIds: [1, 3],
      changedPlanIds: [],
    });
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
    expect(dated).toMatchObject({ id: 2, name: "Beta", date: "2028-02-29" });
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
    const moved = ok(
      await run(["milestone", "move", "gamma", "--before", "ALPHA", "--json"], place),
    );
    expect(moved).toMatchObject([
      { id: 3, name: "Gamma", position: 0 },
      { id: 1, name: "Alpha", position: 1 },
      { id: 2, name: "Beta", position: 2 },
    ]);
    ok(await run(["milestone", "move", "Gamma", "--after", "Beta", "--json"], place));
    expect(await names(place)).toEqual(["Alpha", "Beta", "Gamma"]);
    expect(await tickets(place)).toEqual(before);
    expect(await etags()).toEqual(loaded);
  });

  test("delete clears the milestone from its tickets and changes nothing else on them", async () => {
    const place = await planned();
    const before = await tickets(place);
    const deletion = ok(await run(["milestone", "delete", "ALPHA", "--json"], place));
    expect(deletion).toMatchObject({
      deleted: { id: 1, name: "Alpha", tickets: 2, complete: 1 },
      changedTicketIds: [1, 3],
      changedPlanIds: [],
    });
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
    expect(rename).toMatchObject({
      previousName: "Alpha",
      milestone: { id: 1, name: "Launch" },
      changedTicketIds: [1, 3],
      changedPlanIds: [1, 3],
    });
    const deletion = ok(await run(["milestone", "delete", "Beta", "--json"], place));
    expect(deletion).toMatchObject({
      deleted: { id: 2, name: "Beta" },
      changedTicketIds: [2],
      changedPlanIds: [1, 2],
    });
  });

  test("rename and delete list them in text", async () => {
    const place = await withPlans();
    expect((await run(["milestone", "rename", "ALPHA", "Launch"], place)).stdout).toBe(
      "renamed milestone Alpha to Launch\n2 tickets changed: 1, 3\n2 plans changed: 1, 3\n",
    );
    expect((await run(["milestone", "delete", "Beta"], place)).stdout).toBe(
      "deleted milestone Beta\n1 ticket changed: 2\n2 plans changed: 1, 2\n",
    );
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
});

type Row = ErrorRow<"none">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const ERROR_ROWS: readonly Row[] = [
  // Command-specific check() usage rules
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

  // Not found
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
    name: "describe: no such milestone",
    argv: () => ["milestone", "describe", "Delta", "Why"],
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

  // Validation
  {
    name: "create: invalid name",
    argv: () => ["milestone", "create", " "],
    code: "validation",
    rule: "milestone-name",
  },
  {
    name: "rename: invalid name",
    argv: () => ["milestone", "rename", "Alpha", ""],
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
    argv: () => ["milestone", "date", "Alpha", "2027-04-31"],
    code: "validation",
    rule: "milestone-date",
  },
  {
    name: "rename: malformed etag",
    argv: () => ["milestone", "rename", "Alpha", "Launch", "--if-etag", "abc"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "date: malformed etag",
    argv: () => ["milestone", "date", "Alpha", "", "--if-etag", "abcdefg"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "describe: malformed --if-etag",
    argv: () => ["milestone", "describe", "Alpha", "Why", "--if-etag", "x"],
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

  // Name taken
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

  // Conflict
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

describe("milestone names", () => {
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
