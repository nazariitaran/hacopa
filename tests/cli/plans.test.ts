import { beforeAll, describe, expect, test } from "bun:test";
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
} from "./project-calls.ts";

interface Plan {
  readonly id: number;
  readonly name: string;
  readonly etag: string;
}

async function shown(place: Place, name: string): Promise<Plan> {
  return ok(await run(["plan", "show", name, "--json"], place)) as Plan;
}

async function plans(place: Place): Promise<unknown> {
  return ok(await run(["plan", "list", "--json"], place));
}

/**
 * Milestones Alpha and Beta, and the tickets:
 * 1 Design schema (Alpha, ada, Done), 2 Write store (Alpha, bob, needs 1), 3 Outside prep (no
 * milestone), 4 CLI commands (Alpha, ada, In progress, needs 2 and 3), 5 Docs (Beta, needs 4) and
 * 6 Polish (Beta).
 */
async function tracked(): Promise<Place> {
  const place = await newProject();
  ok(await run(["milestone", "create", "Alpha", "--json"], place));
  ok(await run(["milestone", "create", "Beta", "--json"], place));
  for (const flags of [
    ["--title", "Design schema", "--milestone", "Alpha", "--assignee", "ada", "--status", "Done"],
    ["--title", "Write store", "--milestone", "Alpha", "--assignee", "bob", "--depends-on", "1"],
    ["--title", "Outside prep"],
    [
      ...["--title", "CLI commands", "--milestone", "Alpha", "--assignee", "ada"],
      ...["--status", "In progress", "--depends-on", "2,3"],
    ],
    ["--title", "Docs", "--milestone", "Beta", "--depends-on", "4"],
    ["--title", "Polish", "--milestone", "Beta"],
  ]) {
    ok(await run(["ticket", "create", ...flags, "--json"], place));
  }
  return place;
}

/** `tracked()` with Launch (Alpha and ticket 5, so ticket 3 is an outside card) and Everything. */
async function planned(): Promise<Place> {
  const place = await tracked();
  ok(
    await run(
      ["plan", "create", "Launch", "--include-milestone", "alpha", "--include", "5", "--json"],
      place,
    ),
  );
  ok(await run(["plan", "create", "Everything", "--json"], place));
  return place;
}

describe("the JSON contract", () => {
  test("list sorts the plans by name ignoring case, each with its counts", async () => {
    const place = await planned();
    ok(await run(["plan", "create", "backlog", "--include", "6", "--json"], place));
    expect(await plans(place)).toMatchObject([
      { id: 3, name: "backlog", include: { tickets: [6] }, tickets: 1, complete: 0 },
      { id: 2, name: "Everything", tickets: 6, complete: 1 },
      { id: 1, name: "Launch", include: { milestones: ["Alpha"], tickets: [5] }, tickets: 4 },
    ]);
    expect(await plans(await newProject())).toEqual([]);
  });

  test("create sets the lanes and the four lists; a list left out is empty", async () => {
    const place = await tracked();
    const created = ok(
      await run(
        [
          ...["plan", "create", "Launch", "--lanes", "assignee"],
          ...["--include", "5,3", "--exclude", "2"],
          ...["--include-milestone", "BETA", "--include-milestone", "Alpha"],
          "--json",
        ],
        place,
      ),
    );
    expect(stable(created)).toEqual({
      id: 1,
      name: "Launch",
      description: null,
      lanes: "assignee",
      include: { tickets: [3, 5], milestones: ["Alpha", "Beta"] },
      exclude: { tickets: [2], milestones: [] },
      tickets: 5,
      complete: 1,
      etag: "<etag>",
    });
    const bare = ok(await run(["plan", "create", "All", "--json"], place));
    expect(bare).toMatchObject({
      lanes: "none",
      include: { tickets: [], milestones: [] },
      exclude: { tickets: [], milestones: [] },
      tickets: 6,
      complete: 1,
    });
    const cleared = ok(
      await run(
        ["plan", "create", "None", "--include", "", "--include-milestone", "", "--json"],
        place,
      ),
    );
    expect(cleared).toMatchObject({ include: { tickets: [], milestones: [] }, tickets: 6 });
  });

  test("show with lanes off: one lane, and the outside card in it", async () => {
    const place = await planned();
    const shownPlan = ok(await run(["plan", "show", "LAUNCH", "--json"], place));
    const listed = ((await plans(place)) as Plan[]).find((plan) => plan.id === 1);
    expect(shownPlan).toEqual({
      ...listed,
      layout: {
        lanes: [{ key: null, name: null }],
        nodes: [
          { ticket: 1, lane: 0, step: 0, slot: 0, outside: false, readiness: "done" },
          { ticket: 3, lane: 0, step: 0, slot: 1, outside: true, readiness: "ready" },
          { ticket: 2, lane: 0, step: 1, slot: 0, outside: false, readiness: "ready" },
          { ticket: 4, lane: 0, step: 2, slot: 0, outside: false, readiness: "in-progress" },
          { ticket: 5, lane: 0, step: 3, slot: 0, outside: false, readiness: "blocked" },
        ],
        problems: [],
        steps: 4,
      },
    });
  });

  test("show by assignee: a lane per assignee, no assignee last, the outside card in its own lane", async () => {
    const place = await planned();
    ok(await run(["plan", "update", "1", "--lanes", "assignee", "--json"], place));
    const { layout } = ok(await run(["plan", "show", "Launch", "--json"], place)) as {
      layout: { lanes: unknown; nodes: { ticket: number; lane: number; outside: boolean }[] };
    };
    expect(layout.lanes).toEqual([
      { key: "assignee:ada", name: "ada" },
      { key: "assignee:bob", name: "bob" },
      { key: "assignee", name: null },
    ]);
    expect(layout.nodes.map(({ ticket, lane, outside }) => [ticket, lane, outside])).toEqual([
      [1, 0, false],
      [4, 0, false],
      [2, 1, false],
      [3, 2, true],
      [5, 2, false],
    ]);
  });

  test("show of a plan that holds no tickets", async () => {
    const place = await planned();
    ok(
      await run(
        ["plan", "create", "Empty", "--include-milestone", "Beta", "--exclude", "5,6", "--json"],
        place,
      ),
    );
    expect(ok(await run(["plan", "show", "Empty", "--json"], place))).toMatchObject({
      tickets: 0,
      complete: 0,
      layout: { lanes: [{ key: null, name: null }], nodes: [], problems: [], steps: 0 },
    });
  });

  test("update replaces the lists it names and keeps the others, with a new etag", async () => {
    const place = await planned();
    const loaded = await shown(place, "Launch");
    const updated = ok(
      await run(
        [
          ...["plan", "update", "1", "--exclude", "2", "--include", ""],
          ...["--exclude-milestone", "Beta", "--if-match", loaded.etag, "--json"],
        ],
        place,
      ),
    ) as Plan;
    expect(updated).toMatchObject({
      include: { tickets: [], milestones: ["Alpha"] },
      exclude: { tickets: [2], milestones: ["Beta"] },
      tickets: 2,
    });
    expect(updated.etag).not.toBe(loaded.etag);
    const cleared = ok(
      await run(["plan", "update", "1", "--exclude-milestone", "", "--json"], place),
    );
    expect(cleared).toMatchObject({
      include: { tickets: [], milestones: ["Alpha"] },
      exclude: { tickets: [2], milestones: [] },
    });
    const same = ok(await run(["plan", "update", "1", "--lanes", "none", "--json"], place));
    expect(same).toEqual(cleared);
  });

  test('create and update take --description, from stdin with -; update with "" clears it', async () => {
    const place = await tracked();
    const created = ok(
      await run(["plan", "create", "Launch", "--description", "-", "--json"], place, "# Why\n"),
    ) as Plan & { description: string | null };
    expect(created.description).toBe("# Why\n");
    const changed = ok(
      await run(["plan", "update", "1", "--description", "Because", "--json"], place),
    ) as Plan & { description: string | null };
    expect(changed.description).toBe("Because");
    expect(changed.etag).not.toBe(created.etag);
    expect(await shown(place, "Launch")).toMatchObject({ description: "Because" });
    const fromStdin = ok(
      await run(
        ["plan", "update", "1", "--description", "-", "--json"],
        place,
        "From stdin\nline 2\n",
      ),
    ) as Plan & { description: string | null };
    expect(fromStdin.description).toBe("From stdin\nline 2\n");
    expect(fromStdin.etag).not.toBe(changed.etag);
    expect(await shown(place, "Launch")).toMatchObject({ description: "From stdin\nline 2\n" });
    const cleared = ok(await run(["plan", "update", "1", "--description", "", "--json"], place));
    expect(cleared).toMatchObject({ description: null });
    const same = ok(await run(["plan", "update", "1", "--description", "", "--json"], place));
    expect(same).toEqual(cleared);
  });

  test("rename returns the plan and its previous name; delete the plan as it was", async () => {
    const place = await planned();
    const loaded = await shown(place, "Launch");
    const rename = ok(
      await run(["plan", "rename", "1", "Ship", "--if-match", loaded.etag, "--json"], place),
    ) as { plan: Plan };
    expect(rename).toMatchObject({
      previousName: "Launch",
      plan: { id: 1, name: "Ship", include: { milestones: ["Alpha"], tickets: [5] } },
    });
    expect(rename.plan.etag).not.toBe(loaded.etag);
    const same = ok(await run(["plan", "rename", "1", "Ship", "--json"], place));
    expect(same).toMatchObject({ previousName: "Ship", plan: { etag: rename.plan.etag } });
    const deletion = ok(await run(["plan", "delete", "1", "--json"], place));
    expect(deletion).toEqual({ deleted: (same as { plan: Plan }).plan });
    expect((await plans(place)) as Plan[]).toMatchObject([{ name: "Everything" }]);
  });

  test("trace gives what a ticket needs and unblocks through the plan, and stops at outside cards", async () => {
    const place = await planned();
    expect(ok(await run(["plan", "trace", "Launch", "4", "--json"], place))).toEqual({
      origin: 4,
      needs: [1, 3, 2],
      unblocks: [5],
    });
    expect(ok(await run(["plan", "trace", "1", "3", "--json"], place))).toEqual({
      origin: 3,
      needs: [],
      unblocks: [4, 5],
    });
    expect(ok(await run(["plan", "trace", "launch", "1", "--json"], place))).toEqual({
      origin: 1,
      needs: [],
      unblocks: [2, 4, 5],
    });
  });

  test("a stale --if-match on update and rename is a conflict that writes nothing", async () => {
    const place = await planned();
    const loaded = await shown(place, "Launch");
    const current = ok(
      await run(["plan", "update", "1", "--lanes", "assignee", "--json"], place),
    ) as Plan;
    const before = await plans(place);
    for (const argv of [
      ["plan", "update", "1", "--lanes", "none", "--if-match", loaded.etag],
      ["plan", "update", "1", "--lanes", "assignee", "--if-match", loaded.etag],
      ["plan", "rename", "1", "Ship", "--if-match", loaded.etag],
    ]) {
      const refused = await run([...argv, "--json"], place);
      expect({ exitCode: refused.exitCode, stdout: refused.stdout }).toEqual({
        exitCode: 1,
        stdout: "",
      });
      expect(JSON.parse(refused.stderr)).toMatchObject({
        error: {
          code: "conflict",
          details: { id: current.id, ifEtag: loaded.etag, etag: current.etag },
        },
      });
    }
    expect(await plans(place)).toEqual(before);
  });

  test("a refused list says which tickets and milestones", async () => {
    const place = await planned();
    const details = async (argv: string[]) =>
      (
        JSON.parse((await run([...argv, "--json"], place)).stderr) as {
          error: { details: unknown };
        }
      ).error.details;
    expect(
      await details([
        ...["plan", "update", "1", "--exclude", "5,1"],
        ...["--exclude-milestone", "alpha", "--include", "1,5"],
      ]),
    ).toEqual({ rule: "plan-overlap", tickets: [1, 5], milestones: ["Alpha"] });
    expect(await details(["plan", "update", "1", "--exclude", "5"])).toEqual({
      rule: "plan-overlap",
      tickets: [5],
      milestones: [],
    });
    expect(await details(["plan", "create", "New", "--include", "2,99"])).toEqual({
      rule: "unknown-ticket",
      id: 99,
    });
    expect(await details(["plan", "create", "New", "--exclude-milestone", "Nope"])).toEqual({
      rule: "unknown-milestone",
      name: "Nope",
      milestones: ["Alpha", "Beta"],
    });
    expect(await details(["plan", "trace", "Launch", "6"])).toEqual({ rule: "not-in-plan", id: 6 });
  });
});

describe("human-readable output", () => {
  test("list, create, update, rename and delete", async () => {
    const place = await tracked();
    expect((await run(["plan", "list"], place)).stdout).toBe("no plans\n");
    expect(
      (
        await run(
          ["plan", "create", "Launch", "--include-milestone", "Alpha", "--include", "5"],
          place,
        )
      ).stdout,
    ).toMatchInlineSnapshot(`
      "created plan 1: Launch, holding 4 tickets
      "
    `);
    expect(
      (await run(["plan", "create", "one", "--include", "6"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created plan 2: one, holding 1 ticket
      "
    `);
    expect(
      stableText(
        (await run(["plan", "update", "1", "--lanes", "assignee", "--exclude", "2"], place)).stdout,
      ),
    ).toMatchInlineSnapshot(`
      "plan      Launch
      id        1
      lanes     assignee
      include   tickets #5; milestones Alpha
      exclude   tickets #2; milestones -
      tickets   3, 1 complete
      etag      <etag>
      "
    `);
    expect(
      stableText((await run(["plan", "update", "2", "--include", ""], place)).stdout),
    ).toMatchInlineSnapshot(`
      "plan      one
      id        2
      lanes     none
      include   tickets -; milestones -
      exclude   tickets -; milestones -
      tickets   6, 1 complete
      etag      <etag>
      "
    `);
    expect(
      stableText(
        (await run(["plan", "update", "2", "--description", "Why\n\n- this"], place)).stdout,
      ),
    ).toMatchInlineSnapshot(`
      "plan      one
      id        2
      lanes     none
      include   tickets -; milestones -
      exclude   tickets -; milestones -
      tickets   6, 1 complete
      etag      <etag>

      Why

      - this
      "
    `);
    expect((await run(["plan", "show", "one"], place)).stdout).toMatchInlineSnapshot(`
      "step 1                      step 2                      step 3                      step 4
      ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
      ● #1 Design schema          ▷ #2 Write store            ◐ #4 CLI commands           ⊘ #5 Docs
                                    ← #1                        ← #2, #3                    ← #4
      ▷ #3 Outside prep

      ▷ #6 Polish

      Why

      - this
      "
    `);
    expect((await run(["plan", "list"], place)).stdout).toMatchInlineSnapshot(`
      "1  Launch  assignee  1/3
      2  one     none      1/6
      "
    `);
    expect((await run(["plan", "rename", "2", "Rest"], place)).stdout).toMatchInlineSnapshot(`
      "renamed plan one to Rest
      "
    `);
    expect((await run(["plan", "rename", "2", "Rest"], place)).stdout).toMatchInlineSnapshot(`
      "plan Rest already has that name: no change
      "
    `);
    expect((await run(["plan", "delete", "2"], place)).stdout).toMatchInlineSnapshot(`
      "deleted plan Rest
      "
    `);
  });

  test("list right-aligns the ids to the widest", async () => {
    const place = await newProject();
    for (let n = 1; n <= 10; n++) ok(await run(["plan", "create", `P${n}`, "--json"], place));
    const lines = (await run(["plan", "list"], place)).stdout.split("\n");
    expect([lines[0], lines[1]]).toEqual([" 1  P1   none  0/0", "10  P10  none  0/0"]);
  });

  test("show draws the plan as a text grid, with lanes off and by assignee", async () => {
    const place = await planned();
    expect((await run(["plan", "show", "Launch"], place)).stdout).toMatchInlineSnapshot(`
      "step 1                      step 2                      step 3                      step 4
      ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
      ● #1 Design schema          ▷ #2 Write store            ◐ #4 CLI commands           ⊘ #5 Docs
                                    ← #1                        ← #2, #3                    ← #4
      ▷ #3 Outside prep
        outside the plan
      "
    `);
    ok(await run(["plan", "update", "1", "--lanes", "assignee", "--json"], place));
    expect((await run(["plan", "show", "Launch"], place)).stdout).toMatchInlineSnapshot(`
      "             step 1                      step 2                      step 3                      step 4
      ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
      ada          ● #1 Design schema                                      ◐ #4 CLI commands
                                                                             ← #2, #3
      ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
      bob                                      ▷ #2 Write store
                                                 ← #1
      ───────────────────────────────────────────────────────────────────────────────────────────────────────────────────────────
      no assignee  ▷ #3 Outside prep                                                                   ⊘ #5 Docs
                     outside the plan                                                                    ← #4
      "
    `);
    ok(
      await run(
        ["plan", "create", "Empty", "--include-milestone", "Beta", "--exclude", "5,6", "--json"],
        place,
      ),
    );
    expect((await run(["plan", "show", "Empty"], place)).stdout).toBe(
      "the plan holds no tickets\n",
    );
  });

  test("trace lists what the ticket depends on and blocks, and marks them on the grid", async () => {
    const place = await planned();
    expect((await run(["plan", "trace", "Launch", "2"], place)).stdout).toMatchInlineSnapshot(`
      "#2 depends on #1
      #2 blocks #4, #5

      step 1                      step 2                      step 3                      step 4
      ──────────────────────────────────────────────────────────────────────────────────────────────────────────────
      ↑● #1 Design schema         »▷ #2 Write store           ↓◐ #4 CLI commands          ↓⊘ #5 Docs
                                    ← #1                        ← #2, #3                    ← #4
       ▷ #3 Outside prep
        outside the plan
      "
    `);
    expect((await run(["plan", "trace", "Launch", "3"], place)).stdout).toStartWith(
      "#3 depends on none\n#3 blocks #4, #5\n",
    );
  });
});

type Row = ErrorRow<"none">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const EDITS: readonly string[][] = [
  ["plan", "update", "<id>", "--lanes", "none"],
  ["plan", "rename", "<id>", "Ship"],
  ["plan", "delete", "<id>"],
];

const withId = (line: readonly string[], id: string) =>
  line.map((part) => (part === "<id>" ? id : part));

const MISSING_PLAN: readonly string[][] = [
  ["plan", "show", "Nope"],
  ["plan", "show", "9"],
  ["plan", "trace", "Nope", "1"],
  ["plan", "trace", "9", "1"],
  ...EDITS.map((line) => withId(line, "9")),
];

const ERROR_ROWS: readonly Row[] = [
  ...EDITS.flatMap((line): Row[] => [
    {
      name: `${line[1]}: a name for the id`,
      argv: () => withId(line, "Launch"),
      code: "usage",
      argument: "id",
    },
    {
      name: `${line[1]}: a name for the id with no project`,
      argv: () => withId(line, "Launch"),
      code: "usage",
      argument: "id",
      place: "none",
    },
  ]),
  {
    name: "update: id 0",
    argv: () => ["plan", "update", "0", "--lanes", "none"],
    code: "usage",
    argument: "id",
  },
  {
    name: "update: a name for the id is refused before no change",
    argv: () => ["plan", "update", "Launch"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  {
    name: "create: a bad --lanes",
    argv: () => ["plan", "create", "New", "--lanes", "status"],
    code: "usage",
    flag: "--lanes",
  },
  {
    name: "update: a bad --lanes",
    argv: () => ["plan", "update", "1", "--lanes", "Assignee"],
    code: "usage",
    flag: "--lanes",
  },
  {
    name: "update: a bad --lanes with no project",
    argv: () => ["plan", "update", "1", "--lanes", ""],
    code: "usage",
    flag: "--lanes",
    place: "none",
  },
  {
    name: "create: --include not ids",
    argv: () => ["plan", "create", "New", "--include", "1,x"],
    code: "usage",
    flag: "--include",
  },
  {
    name: "update: --exclude with a space",
    argv: () => ["plan", "update", "1", "--exclude", "1, 2"],
    code: "usage",
    flag: "--exclude",
  },
  {
    name: 'create: "" beside a milestone name',
    argv: () => [
      "plan",
      "create",
      "New",
      "--include-milestone",
      "Alpha",
      "--include-milestone",
      "",
    ],
    code: "usage",
    flag: "--include-milestone",
  },
  {
    name: 'update: "" beside a milestone name',
    argv: () => ["plan", "update", "1", "--exclude-milestone", "", "--exclude-milestone", "Beta"],
    code: "usage",
    flag: "--exclude-milestone",
  },
  { name: "update: no change", argv: () => ["plan", "update", "1"], code: "usage" },
  {
    name: "update: --if-match alone is no change",
    argv: (etag) => ["plan", "update", "1", "--if-match", etag],
    code: "usage",
  },
  {
    name: "update: no change with no project",
    argv: () => ["plan", "update", "1"],
    code: "usage",
    place: "none",
  },
  {
    name: "trace: a ticket id that is not a number",
    argv: () => ["plan", "trace", "Launch", "#1"],
    code: "usage",
    argument: "ticket id",
  },
  {
    name: "trace: a malformed ticket id with no project",
    argv: () => ["plan", "trace", "Launch", "0"],
    code: "usage",
    argument: "ticket id",
    place: "none",
  },

  ...MISSING_PLAN.map(
    (line): Row => ({
      name: `${line.slice(0, 3).join(" ")}: no such plan`,
      argv: () => line,
      code: "not-found",
    }),
  ),
  {
    name: "trace: no such ticket",
    argv: () => ["plan", "trace", "Launch", "99"],
    code: "not-found",
  },

  {
    name: "create: blank name",
    argv: () => ["plan", "create", " "],
    code: "validation",
    rule: "plan-name",
  },
  {
    name: "rename: to a blank name",
    argv: () => ["plan", "rename", "1", ""],
    code: "validation",
    rule: "plan-name",
  },
  {
    name: "create: a name in use, in another case",
    argv: () => ["plan", "create", "launch"],
    code: "name-taken",
  },
  {
    name: "rename: to a name in use",
    argv: () => ["plan", "rename", "1", "EVERYTHING"],
    code: "name-taken",
  },
  {
    name: "create: an unknown ticket",
    argv: () => ["plan", "create", "New", "--include", "1,99"],
    code: "validation",
    rule: "unknown-ticket",
  },
  {
    name: "update: an unknown ticket",
    argv: () => ["plan", "update", "1", "--exclude", "99"],
    code: "validation",
    rule: "unknown-ticket",
  },
  {
    name: "create: an unknown milestone",
    argv: () => ["plan", "create", "New", "--include-milestone", "Nope"],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "update: an unknown milestone",
    argv: () => [
      "plan",
      "update",
      "1",
      "--exclude-milestone",
      "Beta",
      "--exclude-milestone",
      "Nope",
    ],
    code: "validation",
    rule: "unknown-milestone",
  },
  {
    name: "create: a ticket both included and excluded",
    argv: () => ["plan", "create", "New", "--include", "1", "--exclude", "1"],
    code: "validation",
    rule: "plan-overlap",
  },
  {
    name: "update: a milestone both included and excluded",
    argv: () => ["plan", "update", "1", "--exclude-milestone", "ALPHA"],
    code: "validation",
    rule: "plan-overlap",
  },
  {
    name: "update: a new list overlapping a kept one",
    argv: () => ["plan", "update", "1", "--exclude", "5"],
    code: "validation",
    rule: "plan-overlap",
  },
  {
    name: "trace: a ticket not in the plan",
    argv: () => ["plan", "trace", "Launch", "6"],
    code: "validation",
    rule: "not-in-plan",
  },
  {
    name: "update: a malformed etag",
    argv: () => ["plan", "update", "1", "--lanes", "none", "--if-match", "abc"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "rename: a malformed etag",
    argv: () => ["plan", "rename", "1", "Ship", "--if-match", "abcdefg"],
    code: "validation",
    rule: "etag",
  },

  {
    name: "update: another etag",
    argv: (etag) => ["plan", "update", "1", "--lanes", "assignee", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, to the plan as it is",
    argv: (etag) => ["plan", "update", "1", "--lanes", "none", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with an overlap",
    argv: (etag) => ["plan", "update", "1", "--exclude", "5", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag",
    argv: (etag) => ["plan", "rename", "1", "Ship", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag, to a name in use",
    argv: (etag) => ["plan", "rename", "1", "Everything", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
];

describe("every error path", () => {
  let project: Place;
  let none: Place;
  let before: unknown;
  let etag: string;

  beforeAll(async () => {
    project = await planned();
    etag = (await shown(project, "Launch")).etag;
    before = await plans(project);
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project, etag);
  });

  test("leave the plans as they were", async () => {
    expect(await plans(project)).toEqual(before);
  });
});

describe("addressing a plan", () => {
  async function failure(place: Place, argv: string[]) {
    const result = await run([...argv, "--json"], place);
    return (JSON.parse(result.stderr) as { error: unknown }).error;
  }

  test("show and trace take the id, or the name ignoring case; a name of digits keeps its quotes", async () => {
    const place = await planned();
    const byName = ok(await run(["plan", "show", "eVeRyThInG", "--json"], place));
    expect(ok(await run(["plan", "show", "2", "--json"], place))).toEqual(byName);
    expect(byName).toMatchObject({ id: 2, name: "Everything" });
    expect(ok(await run(["plan", "trace", "2", "4", "--json"], place))).toEqual(
      ok(await run(["plan", "trace", "everything", "4", "--json"], place)),
    );
    ok(await run(["plan", "create", "2026", "--json"], place));
    expect(ok(await run(["plan", "show", '"2026"', "--json"], place))).toMatchObject({
      id: 3,
      name: "2026",
    });
    expect(await failure(place, ["plan", "show", "2026"])).toEqual({
      code: "not-found",
      message: "plan 2026 does not exist",
      details: { id: 2026 },
    });
  });

  test("an unknown id or name says which, and a name given for an id is not echoed", async () => {
    const place = await planned();
    expect(await failure(place, ["plan", "rename", "9", "Ship"])).toEqual({
      code: "not-found",
      message: "plan 9 does not exist",
      details: { id: 9 },
    });
    expect(await failure(place, ["plan", "show", "Nope"])).toEqual({
      code: "not-found",
      message: 'no plan is named "Nope"; the plans: Everything, Launch',
      details: { name: "Nope", plans: ["Everything", "Launch"] },
    });
    const refused = await run(["plan", "delete", "ZZMARKER", "--json"], place);
    expect(refused.exitCode).toBe(2);
    expect(refused.stderr).not.toContain("ZZMARKER");
    const { error } = JSON.parse(refused.stderr) as { error: { message: string } };
    expect(error).toMatchObject({ code: "usage", details: { argument: "id" } });
    expect(error.message).toStartWith("<id> is a plan id, a positive whole number;");
  });
});

describe("plan names", () => {
  test("a bad new name never reaches an error message", async () => {
    const place = await planned();
    for (const argv of [
      ["plan", "create", "ZZMARKER\x07"],
      ["plan", "rename", "1", "ZZMARKER\x07"],
    ]) {
      for (const json of [[], ["--json"]]) {
        const result = await run([...argv, ...json], place);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).not.toContain("ZZMARKER");
      }
    }
  });
});
