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
    expect(stable(await plans(place))).toMatchInlineSnapshot(`
      [
        {
          "complete": 0,
          "description": null,
          "etag": "<etag>",
          "exclude": {
            "milestones": [],
            "tickets": [],
          },
          "id": 3,
          "include": {
            "milestones": [],
            "tickets": [
              6,
            ],
          },
          "lanes": "none",
          "name": "backlog",
          "tickets": 1,
        },
        {
          "complete": 1,
          "description": null,
          "etag": "<etag>",
          "exclude": {
            "milestones": [],
            "tickets": [],
          },
          "id": 2,
          "include": {
            "milestones": [],
            "tickets": [],
          },
          "lanes": "none",
          "name": "Everything",
          "tickets": 6,
        },
        {
          "complete": 1,
          "description": null,
          "etag": "<etag>",
          "exclude": {
            "milestones": [],
            "tickets": [],
          },
          "id": 1,
          "include": {
            "milestones": [
              "Alpha",
            ],
            "tickets": [
              5,
            ],
          },
          "lanes": "none",
          "name": "Launch",
          "tickets": 4,
        },
      ]
    `);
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
    expect(stable(created)).toMatchInlineSnapshot(`
      {
        "complete": 1,
        "description": null,
        "etag": "<etag>",
        "exclude": {
          "milestones": [],
          "tickets": [
            2,
          ],
        },
        "id": 1,
        "include": {
          "milestones": [
            "Alpha",
            "Beta",
          ],
          "tickets": [
            3,
            5,
          ],
        },
        "lanes": "assignee",
        "name": "Launch",
        "tickets": 5,
      }
    `);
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
    expect(
      stable(ok(await run(["plan", "show", "LAUNCH", "--json"], place))),
    ).toMatchInlineSnapshot(`
      {
        "complete": 1,
        "description": null,
        "etag": "<etag>",
        "exclude": {
          "milestones": [],
          "tickets": [],
        },
        "id": 1,
        "include": {
          "milestones": [
            "Alpha",
          ],
          "tickets": [
            5,
          ],
        },
        "lanes": "none",
        "layout": {
          "lanes": [
            {
              "key": null,
              "name": null,
            },
          ],
          "nodes": [
            {
              "lane": 0,
              "outside": false,
              "readiness": "done",
              "slot": 0,
              "step": 0,
              "ticket": 1,
            },
            {
              "lane": 0,
              "outside": true,
              "readiness": "ready",
              "slot": 1,
              "step": 0,
              "ticket": 3,
            },
            {
              "lane": 0,
              "outside": false,
              "readiness": "ready",
              "slot": 0,
              "step": 1,
              "ticket": 2,
            },
            {
              "lane": 0,
              "outside": false,
              "readiness": "in-progress",
              "slot": 0,
              "step": 2,
              "ticket": 4,
            },
            {
              "lane": 0,
              "outside": false,
              "readiness": "blocked",
              "slot": 0,
              "step": 3,
              "ticket": 5,
            },
          ],
          "problems": [],
          "steps": 4,
        },
        "name": "Launch",
        "tickets": 4,
      }
    `);
  });

  test("show by assignee: a lane per assignee, no assignee last, the outside card in its own lane", async () => {
    const place = await planned();
    ok(await run(["plan", "update", "Launch", "--lanes", "assignee", "--json"], place));
    expect(
      stable(ok(await run(["plan", "show", "Launch", "--json"], place))),
    ).toMatchInlineSnapshot(`
      {
        "complete": 1,
        "description": null,
        "etag": "<etag>",
        "exclude": {
          "milestones": [],
          "tickets": [],
        },
        "id": 1,
        "include": {
          "milestones": [
            "Alpha",
          ],
          "tickets": [
            5,
          ],
        },
        "lanes": "assignee",
        "layout": {
          "lanes": [
            {
              "key": "assignee:ada",
              "name": "ada",
            },
            {
              "key": "assignee:bob",
              "name": "bob",
            },
            {
              "key": "assignee",
              "name": null,
            },
          ],
          "nodes": [
            {
              "lane": 0,
              "outside": false,
              "readiness": "done",
              "slot": 0,
              "step": 0,
              "ticket": 1,
            },
            {
              "lane": 0,
              "outside": false,
              "readiness": "in-progress",
              "slot": 0,
              "step": 2,
              "ticket": 4,
            },
            {
              "lane": 1,
              "outside": false,
              "readiness": "ready",
              "slot": 0,
              "step": 1,
              "ticket": 2,
            },
            {
              "lane": 2,
              "outside": true,
              "readiness": "ready",
              "slot": 0,
              "step": 0,
              "ticket": 3,
            },
            {
              "lane": 2,
              "outside": false,
              "readiness": "blocked",
              "slot": 0,
              "step": 3,
              "ticket": 5,
            },
          ],
          "problems": [],
          "steps": 4,
        },
        "name": "Launch",
        "tickets": 4,
      }
    `);
  });

  test("show of a plan that holds no tickets", async () => {
    const place = await planned();
    ok(
      await run(
        ["plan", "create", "Empty", "--include-milestone", "Beta", "--exclude", "5,6", "--json"],
        place,
      ),
    );
    expect(
      stable(ok(await run(["plan", "show", "Empty", "--json"], place))),
    ).toMatchInlineSnapshot(`
      {
        "complete": 0,
        "description": null,
        "etag": "<etag>",
        "exclude": {
          "milestones": [],
          "tickets": [
            5,
            6,
          ],
        },
        "id": 3,
        "include": {
          "milestones": [
            "Beta",
          ],
          "tickets": [],
        },
        "lanes": "none",
        "layout": {
          "lanes": [
            {
              "key": null,
              "name": null,
            },
          ],
          "nodes": [],
          "problems": [],
          "steps": 0,
        },
        "name": "Empty",
        "tickets": 0,
      }
    `);
  });

  test("update replaces the lists it names and keeps the others, with a new etag", async () => {
    const place = await planned();
    const loaded = await shown(place, "Launch");
    const updated = ok(
      await run(
        [
          ...["plan", "update", "Launch", "--exclude", "2", "--include", ""],
          ...["--exclude-milestone", "Beta", "--if-etag", loaded.etag, "--json"],
        ],
        place,
      ),
    ) as Plan;
    expect(stable(updated)).toMatchInlineSnapshot(`
      {
        "complete": 1,
        "description": null,
        "etag": "<etag>",
        "exclude": {
          "milestones": [
            "Beta",
          ],
          "tickets": [
            2,
          ],
        },
        "id": 1,
        "include": {
          "milestones": [
            "Alpha",
          ],
          "tickets": [],
        },
        "lanes": "none",
        "name": "Launch",
        "tickets": 2,
      }
    `);
    expect(updated.etag).not.toBe(loaded.etag);
    const cleared = ok(
      await run(["plan", "update", "Launch", "--exclude-milestone", "", "--json"], place),
    );
    expect(cleared).toMatchObject({
      include: { tickets: [], milestones: ["Alpha"] },
      exclude: { tickets: [2], milestones: [] },
    });
    const same = ok(await run(["plan", "update", "Launch", "--lanes", "none", "--json"], place));
    expect(same).toEqual(cleared);
  });

  test('create and update take --description, from stdin with -; update with "" clears it', async () => {
    const place = await tracked();
    const created = ok(
      await run(["plan", "create", "Launch", "--description", "-", "--json"], place, "# Why\n"),
    ) as Plan & { description: string | null };
    expect(created.description).toBe("# Why\n");
    const changed = ok(
      await run(["plan", "update", "launch", "--description", "Because", "--json"], place),
    ) as Plan & { description: string | null };
    expect(changed.description).toBe("Because");
    expect(changed.etag).not.toBe(created.etag);
    expect(await shown(place, "Launch")).toMatchObject({ description: "Because" });
    const cleared = ok(
      await run(["plan", "update", "Launch", "--description", "", "--json"], place),
    );
    expect(cleared).toMatchObject({ description: null });
    const same = ok(await run(["plan", "update", "Launch", "--description", "", "--json"], place));
    expect(same).toEqual(cleared);
  });

  test("rename returns the plan and its previous name; delete the plan as it was", async () => {
    const place = await planned();
    const loaded = await shown(place, "Launch");
    const rename = ok(
      await run(["plan", "rename", "launch", "Ship", "--if-etag", loaded.etag, "--json"], place),
    ) as { plan: Plan };
    expect(stable(rename)).toMatchInlineSnapshot(`
      {
        "plan": {
          "complete": 1,
          "description": null,
          "etag": "<etag>",
          "exclude": {
            "milestones": [],
            "tickets": [],
          },
          "id": 1,
          "include": {
            "milestones": [
              "Alpha",
            ],
            "tickets": [
              5,
            ],
          },
          "lanes": "none",
          "name": "Ship",
          "tickets": 4,
        },
        "previousName": "Launch",
      }
    `);
    expect(rename.plan.etag).not.toBe(loaded.etag);
    const same = ok(await run(["plan", "rename", "ship", "Ship", "--json"], place));
    expect(same).toMatchObject({ previousName: "Ship", plan: { etag: rename.plan.etag } });
    const deletion = ok(await run(["plan", "delete", "SHIP", "--json"], place));
    expect(stable(deletion)).toMatchInlineSnapshot(`
      {
        "deleted": {
          "complete": 1,
          "description": null,
          "etag": "<etag>",
          "exclude": {
            "milestones": [],
            "tickets": [],
          },
          "id": 1,
          "include": {
            "milestones": [
              "Alpha",
            ],
            "tickets": [
              5,
            ],
          },
          "lanes": "none",
          "name": "Ship",
          "tickets": 4,
        },
      }
    `);
    expect((await plans(place)) as Plan[]).toMatchObject([{ name: "Everything" }]);
  });

  test("trace gives what a ticket needs and unblocks through the plan, and stops at outside cards", async () => {
    const place = await planned();
    expect(ok(await run(["plan", "trace", "Launch", "4", "--json"], place))).toMatchInlineSnapshot(`
      {
        "needs": [
          1,
          3,
          2,
        ],
        "origin": 4,
        "unblocks": [
          5,
        ],
      }
    `);
    expect(ok(await run(["plan", "trace", "Launch", "3", "--json"], place))).toEqual({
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

  test("a stale --if-etag on update and rename is a conflict that writes nothing", async () => {
    const place = await planned();
    const loaded = await shown(place, "Launch");
    const current = ok(
      await run(["plan", "update", "Launch", "--lanes", "assignee", "--json"], place),
    ) as Plan;
    const before = await plans(place);
    for (const argv of [
      ["plan", "update", "Launch", "--lanes", "none", "--if-etag", loaded.etag],
      ["plan", "update", "Launch", "--lanes", "assignee", "--if-etag", loaded.etag],
      ["plan", "rename", "Launch", "Ship", "--if-etag", loaded.etag],
    ]) {
      const refused = await run([...argv, "--json"], place);
      expect({ exitCode: refused.exitCode, stdout: refused.stdout }).toEqual({
        exitCode: 1,
        stdout: "",
      });
      expect(JSON.parse(refused.stderr)).toEqual({
        error: {
          code: "conflict",
          message: `plan "Launch" changed since it was loaded: its etag is ${current.etag}, not ${loaded.etag}`,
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
        ...["plan", "update", "Launch", "--exclude", "5,1"],
        ...["--exclude-milestone", "alpha", "--include", "1,5"],
      ]),
    ).toEqual({ rule: "plan-overlap", tickets: [1, 5], milestones: ["Alpha"] });
    expect(await details(["plan", "update", "Launch", "--exclude", "5"])).toEqual({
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
      "created plan Launch, holding 4 tickets
      "
    `);
    expect(
      (await run(["plan", "create", "one", "--include", "6"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created plan one, holding 1 ticket
      "
    `);
    expect(
      stableText(
        (await run(["plan", "update", "launch", "--lanes", "assignee", "--exclude", "2"], place))
          .stdout,
      ),
    ).toMatchInlineSnapshot(`
      "plan      Launch
      lanes     assignee
      include   tickets #5; milestones Alpha
      exclude   tickets #2; milestones -
      tickets   3, 1 complete
      etag      <etag>
      "
    `);
    expect(
      stableText((await run(["plan", "update", "one", "--include", ""], place)).stdout),
    ).toMatchInlineSnapshot(`
      "plan      one
      lanes     none
      include   tickets -; milestones -
      exclude   tickets -; milestones -
      tickets   6, 1 complete
      etag      <etag>
      "
    `);
    expect(
      stableText(
        (await run(["plan", "update", "one", "--description", "Why\n\n- this"], place)).stdout,
      ),
    ).toMatchInlineSnapshot(`
      "plan      one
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
      "Launch  assignee  1/3
      one     none      1/6
      "
    `);
    expect((await run(["plan", "rename", "ONE", "Rest"], place)).stdout).toMatchInlineSnapshot(`
      "renamed plan one to Rest
      "
    `);
    expect((await run(["plan", "rename", "rest", "Rest"], place)).stdout).toMatchInlineSnapshot(`
      "plan Rest already has that name: no change
      "
    `);
    expect((await run(["plan", "delete", "Rest"], place)).stdout).toMatchInlineSnapshot(`
      "deleted plan Rest
      "
    `);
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
    ok(await run(["plan", "update", "Launch", "--lanes", "assignee", "--json"], place));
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

  test("a stale --if-etag", async () => {
    const place = await planned();
    const stale = otherEtag((await shown(place, "Launch")).etag);
    const etags = (text: string) =>
      text
        .replace(/etag is [A-Za-z0-9]{6}, not [A-Za-z0-9]{6}/, "etag is <etag>, not <stale>")
        .replace(
          /"ifEtag":"[A-Za-z0-9]{6}","etag":"[A-Za-z0-9]{6}"/,
          '"ifEtag":"<stale>","etag":"<etag>"',
        );
    const update = await run(
      ["plan", "update", "Launch", "--lanes", "none", "--if-etag", stale],
      place,
    );
    expect(etags(update.stderr)).toMatchInlineSnapshot(`
      "hacopa: plan "Launch" changed since it was loaded: its etag is <etag>, not <stale>
      "
    `);
    const rename = await run(
      ["plan", "rename", "Launch", "Ship", "--if-etag", stale, "--json"],
      place,
    );
    expect(etags(rename.stderr)).toMatchInlineSnapshot(`
      "{"error":{"code":"conflict","message":"plan \\"Launch\\" changed since it was loaded: its etag is <etag>, not <stale>","details":{"id":1,"ifEtag":"<stale>","etag":"<etag>"}}}
      "
    `);
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const LINES = [
  ["plan", "list"],
  ["plan", "show", "Launch"],
  ["plan", "create", "New"],
  ["plan", "update", "Launch", "--lanes", "assignee"],
  ["plan", "rename", "Launch", "Ship"],
  ["plan", "delete", "Launch"],
  ["plan", "trace", "Launch", "1"],
];

const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  LINES.map((line) => ({
    name: `${line.slice(0, 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const MISSING_PLAN: readonly string[][] = [
  ["plan", "show", "Nope"],
  ["plan", "update", "Nope", "--lanes", "none"],
  ["plan", "rename", "Nope", "Ship"],
  ["plan", "delete", "Nope"],
  ["plan", "trace", "Nope", "1"],
];

const ERROR_ROWS: readonly Row[] = [
  { name: "the group alone", argv: () => ["plan"], code: "usage" },
  { name: "unknown command", argv: () => ["plan", "close", "Launch"], code: "usage" },
  { name: "list: an argument", argv: () => ["plan", "list", "Launch"], code: "usage" },
  { name: "show: missing name", argv: () => ["plan", "show"], code: "usage" },
  {
    name: "show: unknown flag",
    argv: () => ["plan", "show", "Launch", "--lanes", "none"],
    code: "usage",
  },
  { name: "create: missing name", argv: () => ["plan", "create"], code: "usage" },
  {
    name: "create: a bad --lanes",
    argv: () => ["plan", "create", "New", "--lanes", "status"],
    code: "usage",
    flag: "--lanes",
  },
  {
    name: "update: a bad --lanes",
    argv: () => ["plan", "update", "Launch", "--lanes", "Assignee"],
    code: "usage",
    flag: "--lanes",
  },
  {
    name: "update: a bad --lanes with no project",
    argv: () => ["plan", "update", "Launch", "--lanes", ""],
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
    argv: () => ["plan", "update", "Launch", "--exclude", "1, 2"],
    code: "usage",
    flag: "--exclude",
  },
  {
    name: "create: --include given twice",
    argv: () => ["plan", "create", "New", "--include", "1", "--include", "2"],
    code: "usage",
    flag: "--include",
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
    argv: () => [
      "plan",
      "update",
      "Launch",
      "--exclude-milestone",
      "",
      "--exclude-milestone",
      "Beta",
    ],
    code: "usage",
    flag: "--exclude-milestone",
  },
  { name: "update: no change", argv: () => ["plan", "update", "Launch"], code: "usage" },
  {
    name: "update: --if-etag alone is no change",
    argv: (etag) => ["plan", "update", "Launch", "--if-etag", etag],
    code: "usage",
  },
  {
    name: "update: no change with no project",
    argv: () => ["plan", "update", "Launch"],
    code: "usage",
    place: "none",
  },
  { name: "rename: missing new name", argv: () => ["plan", "rename", "Launch"], code: "usage" },
  {
    name: "rename: --lanes is not a flag of rename",
    argv: () => ["plan", "rename", "Launch", "Ship", "--lanes", "none"],
    code: "usage",
  },
  { name: "delete: missing name", argv: () => ["plan", "delete"], code: "usage" },
  {
    name: "delete: --if-etag is not a flag of delete",
    argv: (etag) => ["plan", "delete", "Launch", "--if-etag", etag],
    code: "usage",
  },
  { name: "trace: missing ticket id", argv: () => ["plan", "trace", "Launch"], code: "usage" },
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

  ...each("no project", "no-project", "none"),

  ...MISSING_PLAN.map(
    (line): Row => ({
      name: `${line.slice(0, 2).join(" ")}: no such plan`,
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
    name: "create: control character in the name",
    argv: () => ["plan", "create", "a\x1b[2J"],
    code: "validation",
    rule: "plan-name",
  },
  {
    name: "rename: to a blank name",
    argv: () => ["plan", "rename", "Launch", ""],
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
    argv: () => ["plan", "rename", "Launch", "EVERYTHING"],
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
    argv: () => ["plan", "update", "Launch", "--exclude", "99"],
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
      "Launch",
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
    argv: () => ["plan", "update", "Launch", "--exclude-milestone", "ALPHA"],
    code: "validation",
    rule: "plan-overlap",
  },
  {
    name: "update: a new list overlapping a kept one",
    argv: () => ["plan", "update", "Launch", "--exclude", "5"],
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
    argv: () => ["plan", "update", "Launch", "--lanes", "none", "--if-etag", "abc"],
    code: "validation",
    rule: "etag",
  },
  {
    name: "rename: a malformed etag",
    argv: () => ["plan", "rename", "Launch", "Ship", "--if-etag", "abcdefg"],
    code: "validation",
    rule: "etag",
  },

  {
    name: "update: another etag",
    argv: (etag) => [
      "plan",
      "update",
      "Launch",
      "--lanes",
      "assignee",
      "--if-etag",
      otherEtag(etag),
    ],
    code: "conflict",
  },
  {
    name: "update: another etag, to the plan as it is",
    argv: (etag) => ["plan", "update", "Launch", "--lanes", "none", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "update: another etag, with an overlap",
    argv: (etag) => ["plan", "update", "Launch", "--exclude", "5", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag",
    argv: (etag) => ["plan", "rename", "Launch", "Ship", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },
  {
    name: "rename: another etag, to a name in use",
    argv: (etag) => ["plan", "rename", "Launch", "Everything", "--if-etag", otherEtag(etag)],
    code: "conflict",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  let before: unknown;
  let etag: string;

  beforeAll(async () => {
    project = await planned();
    etag = (await shown(project, "Launch")).etag;
    before = await plans(project);
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place], etag);
  });

  test("leave the plans as they were", async () => {
    expect(await plans(project)).toEqual(before);
  });
});

describe("plan names", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await planned();
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      for (const argv of [
        ["plan", "create", "ZZMARKER", "--include-milestone", "Alpha"],
        ["plan", "create", "ZZMARKER-bad", "--include-milestone", "ZZMARKER"],
        ["plan", "show", "ZZMARKER"],
        ["plan", "update", "ZZMARKER", "--lanes", "assignee"],
        ["plan", "trace", "ZZMARKER", "2"],
        ["plan", "rename", "ZZMARKER", "ZZMARKER-next"],
        ["plan", "rename", "ZZMARKER-none", "x"],
        ["plan", "list"],
        ["plan", "delete", "ZZMARKER-next"],
      ]) {
        await run([...argv, ...extra], place);
      }
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"plan delete"');
    expect(logged).not.toContain("ZZMARKER");
  });

  test("a bad new name never reaches an error message", async () => {
    const place = await planned();
    for (const argv of [
      ["plan", "create", "ZZMARKER\x07"],
      ["plan", "rename", "Launch", "ZZMARKER\x07"],
    ]) {
      for (const json of [[], ["--json"]]) {
        const result = await run([...argv, ...json], place);
        expect(result.exitCode).toBe(1);
        expect(result.stderr).not.toContain("ZZMARKER");
      }
    }
  });
});
