import { beforeAll, describe, expect, test } from "bun:test";
import {
  databaseOf,
  type ErrorRow,
  expectErrorRow,
  expectOutcome,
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

async function seeded(): Promise<Place> {
  const place = await newProject();
  ok(await run(["ticket", "create", "--title", "First ticket", "--json"], place));
  ok(
    await run(
      ["page", "create", "Guide", "--body", "-", "--json"],
      place,
      "# Guide\n\nCheck **the config** first.\n\nRepeat token here and token there.\n",
    ),
  );
  ok(
    await run(
      ["page", "create", "Notes", "--body", "-", "--json"],
      place,
      "# Notes\n\nKeep it short.\n",
    ),
  );
  return place;
}

describe("page comments JSON contract", () => {
  test("create, show, list, reply, resolve, reopen and delete", async () => {
    const place = await seeded();
    const created = ok(
      await run(
        [
          "comment",
          "create",
          "guide",
          "--quote",
          "Check the config first.",
          "--body",
          "-",
          "--author",
          "ada",
          "--json",
        ],
        place,
        "Verify the default path.",
      ),
    );
    expect(stable(created)).toMatchInlineSnapshot(`
      {
        "anchors": [
          {
            "detached": false,
            "end": 23,
            "prefix": "",
            "quote": "Check the config first.",
            "segmentKey": "0:1:0",
            "start": 0,
            "suffix": "",
          },
        ],
        "comments": [
          {
            "author": "ada",
            "body": "Verify the default path.",
            "created": "<time>",
            "id": 1,
            "threadId": 1,
          },
        ],
        "created": "<time>",
        "id": 1,
        "pageId": 1,
        "resolved": false,
        "updated": "<time>",
      }
    `);

    const shown = ok(await run(["comment", "show", "1", "--json"], place));
    expect(stable(shown)).toMatchInlineSnapshot(`
      {
        "anchors": [
          {
            "detached": false,
            "end": 23,
            "prefix": "",
            "quote": "Check the config first.",
            "segmentKey": "0:1:0",
            "start": 0,
            "suffix": "",
          },
        ],
        "comments": [
          {
            "author": "ada",
            "body": "Verify the default path.",
            "created": "<time>",
            "id": 1,
            "threadId": 1,
          },
        ],
        "created": "<time>",
        "id": 1,
        "pageId": 1,
        "pageName": "Guide",
        "resolved": false,
        "updated": "<time>",
      }
    `);

    const replied = ok(
      await run(["comment", "reply", "1", "--body", "-", "--json"], place, "Fixed in docs."),
    );
    expect(stable(replied)).toMatchInlineSnapshot(`
      {
        "anchors": [
          {
            "detached": false,
            "end": 23,
            "prefix": "",
            "quote": "Check the config first.",
            "segmentKey": "0:1:0",
            "start": 0,
            "suffix": "",
          },
        ],
        "comments": [
          {
            "author": "ada",
            "body": "Verify the default path.",
            "created": "<time>",
            "id": 1,
            "threadId": 1,
          },
          {
            "author": null,
            "body": "Fixed in docs.",
            "created": "<time>",
            "id": 2,
            "threadId": 1,
          },
        ],
        "created": "<time>",
        "id": 1,
        "pageId": 1,
        "resolved": false,
        "updated": "<time>",
      }
    `);

    const listed = ok(await run(["comment", "list", "--json"], place));
    expect(stable(listed)).toMatchInlineSnapshot(`
      [
        {
          "anchors": [
            {
              "detached": false,
              "end": 23,
              "prefix": "",
              "quote": "Check the config first.",
              "segmentKey": "0:1:0",
              "start": 0,
              "suffix": "",
            },
          ],
          "comments": [
            {
              "author": "ada",
              "body": "Verify the default path.",
              "created": "<time>",
              "id": 1,
              "threadId": 1,
            },
            {
              "author": null,
              "body": "Fixed in docs.",
              "created": "<time>",
              "id": 2,
              "threadId": 1,
            },
          ],
          "created": "<time>",
          "id": 1,
          "pageId": 1,
          "pageName": "Guide",
          "resolved": false,
          "updated": "<time>",
        },
      ]
    `);

    const resolved = ok(await run(["comment", "resolve", "1", "--json"], place));
    expect(resolved).toMatchObject({ id: 1, resolved: true });
    expect(ok(await run(["comment", "list", "--json"], place))).toEqual([]);
    expect(
      (
        ok(await run(["comment", "list", "--status", "resolved", "--json"], place)) as {
          id: number;
        }[]
      ).map((t) => t.id),
    ).toEqual([1]);
    expect(
      (
        ok(await run(["comment", "list", "--status", "all", "--json"], place)) as { id: number }[]
      ).map((t) => t.id),
    ).toEqual([1]);

    const reopened = ok(await run(["comment", "reopen", "1", "--json"], place));
    expect(reopened).toMatchObject({ id: 1, resolved: false });

    const deleted = ok(await run(["comment", "delete", "1", "--json"], place));
    expect(stable(deleted)).toMatchInlineSnapshot(`
      {
        "deleted": {
          "anchors": [
            {
              "detached": false,
              "end": 23,
              "prefix": "",
              "quote": "Check the config first.",
              "segmentKey": "0:1:0",
              "start": 0,
              "suffix": "",
            },
          ],
          "comments": [
            {
              "author": "ada",
              "body": "Verify the default path.",
              "created": "<time>",
              "id": 1,
              "threadId": 1,
            },
            {
              "author": null,
              "body": "Fixed in docs.",
              "created": "<time>",
              "id": 2,
              "threadId": 1,
            },
          ],
          "created": "<time>",
          "id": 1,
          "pageId": 1,
          "resolved": false,
          "updated": "<time>",
        },
      }
    `);
    expect(ok(await run(["comment", "list", "--status", "all", "--json"], place))).toEqual([]);
  });

  test("--occurrence selects a repeated quote, and list orders per-page detached last and cross-page most recently updated first", async () => {
    const place = await seeded();
    const second = ok(
      await run(
        [
          "comment",
          "create",
          "Guide",
          "--quote",
          "token",
          "--occurrence",
          "2",
          "--body",
          "Second token.",
          "--json",
        ],
        place,
      ),
    ) as { id: number; anchors: { start: number; suffix: string }[] };
    expect(second.anchors[0]?.suffix).toBe(" there.");

    ok(
      await run(
        [
          "comment",
          "create",
          "Guide",
          "--quote",
          "Check the config first.",
          "--body",
          "Config.",
          "--json",
        ],
        place,
      ),
    );
    ok(
      await run(
        ["comment", "create", "Notes", "--quote", "Keep it short.", "--body", "Good.", "--json"],
        place,
      ),
    );

    // Thread 1 was created on the later paragraph ("token") and thread 2 on the earlier paragraph ("Check the config first.").
    // Per-page list orders attached threads in page order: [2, 1], not creation order [1, 2].
    const onGuideAttached = ok(
      await run(["comment", "list", "--page", "Guide", "--json"], place),
    ) as {
      id: number;
    }[];
    expect(onGuideAttached.map((t) => t.id)).toEqual([2, 1]);

    // Reply to thread 1 so it becomes the most recently updated thread across the project.
    ok(await run(["comment", "reply", "1", "--body", "Bumped.", "--json"], place));
    const across = ok(await run(["comment", "list", "--json"], place)) as {
      id: number;
      pageName: string;
    }[];
    expect(across.map((t) => [t.id, t.pageName])).toEqual([
      [1, "Guide"],
      [3, "Notes"],
      [2, "Guide"],
    ]);

    // Edit Guide to remove the first thread's quoted text ("token"), detaching thread 1 while keeping thread 2.
    ok(
      await run(
        ["page", "update", "Guide", "--body", "# Guide\n\nCheck **the config** first.\n", "--json"],
        place,
      ),
    );
    const onGuide = ok(await run(["comment", "list", "--page", "Guide", "--json"], place)) as {
      id: number;
      anchors: { detached: boolean }[];
    }[];
    expect(onGuide.map((t) => [t.id, t.anchors[0]?.detached])).toEqual([
      [2, false],
      [1, true],
    ]);
  });

  test("ambiguous quote reports numbered occurrences and markdown-marker quote gives drawn hint", async () => {
    const place = await seeded();
    const ambig = await run(
      ["comment", "create", "Guide", "--quote", "token", "--body", "Which?", "--json"],
      place,
    );
    expect([ambig.exitCode, ambig.stdout]).toEqual([1, ""]);
    expect(oneDocument(ambig.stderr)).toMatchObject({
      error: {
        code: "validation",
        details: {
          rule: "quote-ambiguous",
          occurrences: [
            { occurrence: 1, line: 5, quote: "token", suffix: " here and token there." },
            { occurrence: 2, line: 5, quote: "token", suffix: " there." },
          ],
        },
      },
    });
    expect(ambig.stderr).toContain("line 5 ");

    const hinted = await run(
      ["comment", "create", "Guide", "--quote", "**the config**", "--body", "Bold?", "--json"],
      place,
    );
    expect([hinted.exitCode, hinted.stdout]).toEqual([1, ""]);
    expect(oneDocument(hinted.stderr)).toMatchObject({
      error: {
        code: "validation",
        details: {
          rule: "quote-not-found",
          hint: "the config",
        },
      },
    });
  });
});

describe("ticket comments JSON contract and ticket show commentCount", () => {
  test("add, list, delete and ticket show commentCount", async () => {
    const place = await seeded();
    expect(ok(await run(["ticket", "show", "1", "--json"], place))).toMatchObject({
      id: 1,
      commentCount: 0,
    });
    expect(ok(await run(["ticket", "comment", "list", "1", "--json"], place))).toEqual([]);

    const added = ok(
      await run(
        ["ticket", "comment", "add", "1", "--body", "-", "--author", "ada", "--json"],
        place,
        "First note.",
      ),
    );
    expect(stable(added)).toMatchInlineSnapshot(`
      {
        "author": "ada",
        "body": "First note.",
        "created": "<time>",
        "id": 1,
        "ticketId": 1,
      }
    `);

    const second = ok(
      await run(["ticket", "comment", "add", "1", "--body", "Second note.", "--json"], place),
    );
    expect(stable(second)).toMatchInlineSnapshot(`
      {
        "author": null,
        "body": "Second note.",
        "created": "<time>",
        "id": 2,
        "ticketId": 1,
      }
    `);

    expect(ok(await run(["ticket", "show", "1", "--json"], place))).toMatchObject({
      id: 1,
      commentCount: 2,
    });

    const listed = ok(await run(["ticket", "comment", "list", "1", "--json"], place));
    expect(stable(listed)).toMatchInlineSnapshot(`
      [
        {
          "author": "ada",
          "body": "First note.",
          "created": "<time>",
          "id": 1,
          "ticketId": 1,
        },
        {
          "author": null,
          "body": "Second note.",
          "created": "<time>",
          "id": 2,
          "ticketId": 1,
        },
      ]
    `);

    const deleted = ok(await run(["ticket", "comment", "delete", "1", "--json"], place));
    expect(stable(deleted)).toMatchInlineSnapshot(`
      {
        "deleted": {
          "author": "ada",
          "body": "First note.",
          "created": "<time>",
          "id": 1,
          "ticketId": 1,
        },
      }
    `);
    expect(ok(await run(["ticket", "show", "1", "--json"], place))).toMatchObject({
      id: 1,
      commentCount: 1,
    });
  });
});

describe("author defaulting", () => {
  test("uses user setting name when --author is omitted, null when unset, and allows override", async () => {
    const place = await seeded();
    // Unset user name -> null
    const anonThread = ok(
      await run(
        ["comment", "create", "Notes", "--quote", "Keep it short.", "--body", "Anon.", "--json"],
        place,
      ),
    );
    expect(anonThread).toMatchObject({ comments: [{ author: null }] });

    // Set user name -> defaults to user name across create, reply, ticket comment add
    ok(await run(["settings", "set", "name", "Grace", "--scope", "user", "--json"], place));
    const namedThread = ok(
      await run(
        [
          "comment",
          "create",
          "Guide",
          "--quote",
          "Check the config first.",
          "--body",
          "Hi.",
          "--json",
        ],
        place,
      ),
    );
    expect(namedThread).toMatchObject({ comments: [{ author: "Grace" }] });

    const namedReply = ok(
      await run(["comment", "reply", "1", "--body", "Me too.", "--json"], place),
    );
    expect(namedReply).toMatchObject({ comments: [{ author: null }, { author: "Grace" }] });

    const namedTicket = ok(
      await run(["ticket", "comment", "add", "1", "--body", "On it.", "--json"], place),
    );
    expect(namedTicket).toMatchObject({ author: "Grace" });

    // Explicit --author overrides, and --author "" gives null
    const overrideTicket = ok(
      await run(
        ["ticket", "comment", "add", "1", "--body", "Override.", "--author", "Ada", "--json"],
        place,
      ),
    );
    expect(overrideTicket).toMatchObject({ author: "Ada" });

    const clearedTicket = ok(
      await run(
        ["ticket", "comment", "add", "1", "--body", "Anonymous.", "--author", "", "--json"],
        place,
      ),
    );
    expect(clearedTicket).toMatchObject({ author: null });
  });
});

describe("human-readable output", () => {
  test("page comment and ticket comment commands, plus ticket show comment count", async () => {
    const place = await seeded();
    expect((await run(["comment", "list"], place)).stdout).toBe("no comments\n");
    expect((await run(["ticket", "comment", "list", "1"], place)).stdout).toBe("no comments\n");

    expect(
      (
        await run(
          [
            "comment",
            "create",
            "Guide",
            "--quote",
            "Check the config first.",
            "--body",
            "-",
            "--author",
            "ada",
          ],
          place,
          "Verify the default path.",
        )
      ).stdout,
    ).toMatchInlineSnapshot(`
      "created thread 1 on Guide
      "
    `);

    expect(
      (await run(["comment", "reply", "1", "--body", "Fixed."], place)).stdout,
    ).toMatchInlineSnapshot(`
      "replied to thread 1
      "
    `);

    expect(stableText((await run(["comment", "list"], place)).stdout)).toMatchInlineSnapshot(`
      "1  open  Guide  "Check the config first."  2 comments  <time>
      "
    `);

    expect(stableText((await run(["comment", "show", "1"], place)).stdout)).toMatchInlineSnapshot(`
      "thread 1: open (Guide)
      quote     "Check the config first."
      created   <time>
      updated   <time>

      #1  ada  <time>
      Verify the default path.

      #2  Anonymous  <time>
      Fixed.
      "
    `);

    expect((await run(["comment", "resolve", "1"], place)).stdout).toMatchInlineSnapshot(`
      "resolved thread 1
      "
    `);
    expect((await run(["comment", "reopen", "1"], place)).stdout).toMatchInlineSnapshot(`
      "reopened thread 1
      "
    `);
    expect((await run(["comment", "delete", "1"], place)).stdout).toMatchInlineSnapshot(`
      "deleted thread 1
      "
    `);

    expect(
      (
        await run(
          ["ticket", "comment", "add", "1", "--body", "-", "--author", "ada"],
          place,
          "Needs tests.",
        )
      ).stdout,
    ).toMatchInlineSnapshot(`
      "added comment 1 to ticket 1
      "
    `);
    expect(
      (await run(["ticket", "comment", "add", "1", "--body", "On it."], place)).stdout,
    ).toMatchInlineSnapshot(`
      "added comment 2 to ticket 1
      "
    `);

    expect(
      stableText((await run(["ticket", "comment", "list", "1"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "#1  ada  <time>
      Needs tests.

      #2  Anonymous  <time>
      On it.
      "
    `);

    expect(stableText((await run(["ticket", "show", "1"], place)).stdout)).toMatchInlineSnapshot(`
      "ticket 1: First ticket
      status    To do (unstarted)
      tags      -
      assignee  -
      milestone -
      depends   -
      created   <time>
      updated   <time>
      etag      <etag>
      comments  2
      "
    `);

    expect((await run(["ticket", "comment", "delete", "1"], place)).stdout).toMatchInlineSnapshot(`
      "deleted comment 1 from ticket 1
      "
    `);
  });

  test("escape sequences in comment bodies, quotes and authors print with no ESC byte", async () => {
    const place = await seeded();
    ok(
      await run(
        [
          "comment",
          "create",
          "Notes",
          "--quote",
          "Keep it short.",
          "--body",
          "placeholder",
          "--json",
        ],
        place,
      ),
    );
    ok(await run(["ticket", "comment", "add", "1", "--body", "placeholder", "--json"], place));

    const evilAuthor = "Evil\x1b]52;c;SGVsbG8=\x07 author";
    const evilBody = "Body\x1b[2J text";
    const evilQuote = "Quote\x1b]52;c;SGVsbG8=\x07\x1b[31m text";
    const db = databaseOf(place.home);
    db.run("UPDATE page_comment SET author = ?, body = ? WHERE id = 1", [evilAuthor, evilBody]);
    db.run("UPDATE page_thread_anchor SET quote = ? WHERE thread_id = 1", [evilQuote]);
    db.run("UPDATE ticket_comment SET author = ?, body = ? WHERE id = 1", [evilAuthor, evilBody]);
    db.close();

    for (const argv of [
      ["comment", "list"],
      ["comment", "show", "1"],
      ["ticket", "comment", "list", "1"],
    ]) {
      const result = await run(argv, place);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    expect((await run(["comment", "list"], place)).stdout).toContain("Quote text");
    expect((await run(["comment", "show", "1"], place)).stdout).toContain("Quote text");
    expect((await run(["comment", "show", "1"], place)).stdout).toContain("Evil author");
    expect((await run(["comment", "show", "1"], place)).stdout).toContain("Body text");
    expect((await run(["ticket", "comment", "list", "1"], place)).stdout).toContain("Evil author");
    expect((await run(["ticket", "comment", "list", "1"], place)).stdout).toContain("Body text");

    const listJson = await run(["comment", "list", "--json"], place);
    expect(listJson.stdout).not.toContain("\x1b");
    expect(listJson.stdout).toContain("Quote\\u001b]52;c;SGVsbG8=\\u0007\\u001b[31m text");
    const json = await run(["comment", "show", "1", "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("\\u001b]52");
    expect(json.stdout).toContain("Quote\\u001b]52;c;SGVsbG8=\\u0007\\u001b[31m text");
  });
});

type Row = ErrorRow<"none" | "newer-schema">;

const LINES = [
  ["comment", "list"],
  ["comment", "show", "1"],
  ["comment", "create", "Guide", "--quote", "Check the config first.", "--body", "x"],
  ["comment", "reply", "1", "--body", "x"],
  ["comment", "resolve", "1"],
  ["comment", "reopen", "1"],
  ["comment", "delete", "1"],
  ["ticket", "comment", "list", "1"],
  ["ticket", "comment", "add", "1", "--body", "x"],
  ["ticket", "comment", "delete", "1"],
];

const each = (name: string, code: string, place: NonNullable<Row["place"]>): Row[] =>
  LINES.map((line) => ({
    name: `${line.slice(0, line[0] === "ticket" ? 3 : 2).join(" ")}: ${name}`,
    argv: () => line,
    code,
    place,
  }));

const ERROR_ROWS: readonly Row[] = [
  { name: "comment group alone", argv: () => ["comment"], code: "usage" },
  { name: "ticket comment group alone", argv: () => ["ticket", "comment"], code: "usage" },
  { name: "comment list: extra argument", argv: () => ["comment", "list", "Guide"], code: "usage" },
  { name: "comment list: unknown flag", argv: () => ["comment", "list", "--bogus"], code: "usage" },
  { name: "comment show: missing id", argv: () => ["comment", "show"], code: "usage" },
  {
    name: "comment show: bad id",
    argv: () => ["comment", "show", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "comment show: bad id with no project",
    argv: () => ["comment", "show", "0"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  {
    name: "comment create: missing page",
    argv: () => ["comment", "create", "--quote", "q", "--body", "b"],
    code: "usage",
  },
  {
    name: "comment create: missing --quote",
    argv: () => ["comment", "create", "Guide", "--body", "b"],
    code: "usage",
    flag: "--quote",
  },
  {
    name: "comment create: missing --body",
    argv: () => ["comment", "create", "Guide", "--quote", "q"],
    code: "usage",
    flag: "--body",
  },
  ...["0", "-1", "abc", "1.5", "01"].map(
    (occ): Row => ({
      name: `comment create: bad --occurrence ${JSON.stringify(occ)}`,
      argv: () => [
        "comment",
        "create",
        "Guide",
        "--quote",
        "token",
        "--occurrence",
        occ,
        "--body",
        "x",
      ],
      code: "usage",
      flag: "--occurrence",
    }),
  ),
  {
    name: "comment create: bad --occurrence with no project",
    argv: () => [
      "comment",
      "create",
      "Guide",
      "--quote",
      "token",
      "--occurrence",
      "0",
      "--body",
      "x",
    ],
    code: "usage",
    flag: "--occurrence",
    place: "none",
  },
  {
    name: "comment reply: missing --body",
    argv: () => ["comment", "reply", "1"],
    code: "usage",
    flag: "--body",
  },
  {
    name: "comment reply: bad id",
    argv: () => ["comment", "reply", "0", "--body", "x"],
    code: "usage",
    argument: "id",
  },
  {
    name: "comment resolve: bad id",
    argv: () => ["comment", "resolve", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "comment reopen: bad id",
    argv: () => ["comment", "reopen", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "comment delete: bad id",
    argv: () => ["comment", "delete", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "ticket comment list: bad ticket-id",
    argv: () => ["ticket", "comment", "list", "abc"],
    code: "usage",
    argument: "ticket-id",
  },
  {
    name: "ticket comment add: missing --body",
    argv: () => ["ticket", "comment", "add", "1"],
    code: "usage",
    flag: "--body",
  },
  {
    name: "ticket comment add: bad ticket-id",
    argv: () => ["ticket", "comment", "add", "0", "--body", "x"],
    code: "usage",
    argument: "ticket-id",
  },
  {
    name: "ticket comment delete: bad comment-id",
    argv: () => ["ticket", "comment", "delete", "abc"],
    code: "usage",
    argument: "comment-id",
  },

  ...each("no project", "no-project", "none"),

  {
    name: "comment list: missing --page",
    argv: () => ["comment", "list", "--page", "Missing"],
    code: "not-found",
  },
  {
    name: "comment show: missing thread",
    argv: () => ["comment", "show", "99"],
    code: "not-found",
  },
  {
    name: "comment create: missing page",
    argv: () => ["comment", "create", "Missing", "--quote", "x", "--body", "y"],
    code: "not-found",
  },
  {
    name: "comment reply: missing thread",
    argv: () => ["comment", "reply", "99", "--body", "x"],
    code: "not-found",
  },
  {
    name: "comment resolve: missing thread",
    argv: () => ["comment", "resolve", "99"],
    code: "not-found",
  },
  {
    name: "comment reopen: missing thread",
    argv: () => ["comment", "reopen", "99"],
    code: "not-found",
  },
  {
    name: "comment delete: missing thread",
    argv: () => ["comment", "delete", "99"],
    code: "not-found",
  },
  {
    name: "ticket comment list: missing ticket",
    argv: () => ["ticket", "comment", "list", "99"],
    code: "not-found",
  },
  {
    name: "ticket comment add: missing ticket",
    argv: () => ["ticket", "comment", "add", "99", "--body", "x"],
    code: "not-found",
  },
  {
    name: "ticket comment delete: missing comment",
    argv: () => ["ticket", "comment", "delete", "99"],
    code: "not-found",
  },

  {
    name: "comment list: invalid --status",
    argv: () => ["comment", "list", "--status", "closed"],
    code: "validation",
    rule: "unknown-thread-status",
  },
  {
    name: "comment create: empty quote",
    argv: () => ["comment", "create", "Guide", "--quote", "   ", "--body", "x"],
    code: "validation",
    rule: "comment-quote",
  },
  {
    name: "comment create: quote not found",
    argv: () => ["comment", "create", "Guide", "--quote", "no such phrase", "--body", "x"],
    code: "validation",
    rule: "quote-not-found",
  },
  {
    name: "comment create: quote with markdown markers hints drawn text",
    argv: () => ["comment", "create", "Guide", "--quote", "**the config**", "--body", "x"],
    code: "validation",
    rule: "quote-not-found",
  },
  {
    name: "comment create: cross-block quote",
    argv: () => [
      "comment",
      "create",
      "Guide",
      "--quote",
      "Check the config first.\n\nRepeat token",
      "--body",
      "x",
    ],
    code: "validation",
    rule: "quote-cross-block",
  },
  {
    name: "comment create: ambiguous quote",
    argv: () => ["comment", "create", "Guide", "--quote", "token", "--body", "x"],
    code: "validation",
    rule: "quote-ambiguous",
  },
  {
    name: "comment create: out-of-range --occurrence",
    argv: () => [
      "comment",
      "create",
      "Guide",
      "--quote",
      "token",
      "--occurrence",
      "3",
      "--body",
      "x",
    ],
    code: "validation",
    rule: "quote-occurrence",
  },
  {
    name: "comment create: empty body",
    argv: () => [
      "comment",
      "create",
      "Guide",
      "--quote",
      "Check the config first.",
      "--body",
      "   ",
    ],
    code: "validation",
    rule: "comment-body",
  },
  {
    name: "comment create: invalid author",
    argv: () => [
      "comment",
      "create",
      "Guide",
      "--quote",
      "Check the config first.",
      "--body",
      "x",
      "--author",
      "  ",
    ],
    code: "validation",
    rule: "author",
  },
  {
    name: "comment create: non-UTF-8 body",
    argv: () => ["comment", "create", "Guide", "--quote", "Check the config first.", "--body", "-"],
    stdin: new Uint8Array([0xff, 0xfe]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "comment reply: empty body",
    argv: () => ["comment", "reply", "1", "--body", "  "],
    code: "validation",
    rule: "comment-body",
  },
  {
    name: "comment reply: invalid author",
    argv: () => ["comment", "reply", "1", "--body", "x", "--author", "a\nb"],
    code: "validation",
    rule: "author",
  },
  {
    name: "ticket comment add: empty body",
    argv: () => ["ticket", "comment", "add", "1", "--body", "  "],
    code: "validation",
    rule: "comment-body",
  },
  {
    name: "ticket comment add: invalid author",
    argv: () => ["ticket", "comment", "add", "1", "--body", "x", "--author", "a\x07b"],
    code: "validation",
    rule: "author",
  },
  {
    name: "ticket comment add: non-UTF-8 body",
    argv: () => ["ticket", "comment", "add", "1", "--body", "-"],
    stdin: new Uint8Array([0xc3]),
    code: "validation",
    rule: "body-utf8",
  },

  ...each("database stamped by a newer hacopa", "schema-version", "newer-schema"),
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;

  beforeAll(async () => {
    project = await seeded();
    ok(
      await run(
        ["comment", "create", "Notes", "--quote", "Keep it short.", "--body", "Seeded.", "--json"],
        project,
      ),
    );
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place]);
  });
});

describe("comment bodies, quotes and authors", () => {
  test("never reach the log folder, at info and at debug", async () => {
    const place = await seeded();
    ok(
      await run(
        ["page", "create", "LogCheck", "--body", "Find ZZMARKER quote here.\n", "--json"],
        place,
      ),
    );
    for (const extra of [[], ["--debug"], ["--json"], ["--debug", "--json"]]) {
      await expectOutcome(
        [
          "comment",
          "create",
          "LogCheck",
          "--quote",
          "ZZMARKER quote",
          "--body",
          "-",
          "--author",
          "ZZMARKER author",
          ...extra,
        ],
        null,
        place,
        "ZZMARKER body",
      );
      const threads = ok(await run(["comment", "list", "--page", "LogCheck", "--json"], place)) as {
        id: number;
      }[];
      const threadId = String(threads[0]?.id ?? 1);
      await expectOutcome(
        [
          "comment",
          "reply",
          threadId,
          "--body",
          "-",
          "--author",
          "ZZMARKER reply-author",
          ...extra,
        ],
        null,
        place,
        "ZZMARKER reply-body",
      );
      await expectOutcome(["comment", "show", threadId, ...extra], null, place);
      await expectOutcome(["comment", "resolve", threadId, ...extra], null, place);
      await expectOutcome(["comment", "reopen", threadId, ...extra], null, place);
      await expectOutcome(["comment", "delete", threadId, ...extra], null, place);
      await expectOutcome(
        [
          "ticket",
          "comment",
          "add",
          "1",
          "--body",
          "-",
          "--author",
          "ZZMARKER ticket-author",
          ...extra,
        ],
        null,
        place,
        "ZZMARKER ticket-body",
      );
      const tComments = ok(await run(["ticket", "comment", "list", "1", "--json"], place)) as {
        id: number;
      }[];
      const commentId = String(tComments[0]?.id ?? 1);
      await expectOutcome(["ticket", "comment", "delete", commentId, ...extra], null, place);

      // Failing calls carrying ZZMARKER in flags, bodies, and malformed id arguments.
      for (const [argv, code] of [
        [["comment", "list", "--page", "ZZMARKER-missing"], "not-found"],
        [["comment", "list", "--status", "ZZMARKER-status"], "validation"],
        [["comment", "show", "ZZMARKER-id"], "usage"],
        [
          ["comment", "create", "ZZMARKER-missing", "--quote", "ZZMARKER-quote", "--body", "-"],
          "not-found",
        ],
        [
          ["comment", "create", "LogCheck", "--quote", "ZZMARKER-missing-quote", "--body", "-"],
          "validation",
        ],
        [
          [
            "comment",
            "create",
            "LogCheck",
            "--quote",
            "ZZMARKER quote",
            "--body",
            "-",
            "--author",
            "ZZMARKER\nbad",
          ],
          "validation",
        ],
        [["comment", "reply", "ZZMARKER-id", "--body", "-"], "usage"],
        [["comment", "resolve", "ZZMARKER-id"], "usage"],
        [["comment", "reopen", "ZZMARKER-id"], "usage"],
        [["comment", "delete", "ZZMARKER-id"], "usage"],
        [["ticket", "comment", "list", "ZZMARKER-id"], "usage"],
        [
          ["ticket", "comment", "add", "1", "--body", "-", "--author", "ZZMARKER\x07bad"],
          "validation",
        ],
        [["ticket", "comment", "add", "ZZMARKER-id", "--body", "-"], "usage"],
        [["ticket", "comment", "delete", "ZZMARKER-id"], "usage"],
      ] as const) {
        await expectOutcome([...argv, ...extra], code, place, "ZZMARKER failing-body");
      }
    }
    const logged = loggedText(place.home);
    expect(logged).toContain('"command":"comment create"');
    expect(logged).toContain('"command":"ticket comment add"');
    expect(logged.toLowerCase()).not.toContain("zzmarker");
  });
});
