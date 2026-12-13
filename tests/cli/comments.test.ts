import { beforeAll, describe, expect, test } from "bun:test";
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
          "page-comment",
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
    expect(stable(created)).toEqual({
      id: 1,
      pageId: 1,
      resolved: false,
      anchors: [
        {
          quote: "Check the config first.",
          prefix: "",
          suffix: "",
          segmentKey: "0:1:0",
          start: 0,
          end: 23,
          detached: false,
        },
      ],
      comments: [
        {
          id: 1,
          threadId: 1,
          author: "ada",
          body: "Verify the default path.",
          created: "<time>",
        },
      ],
      created: "<time>",
      updated: "<time>",
    });

    const shown = ok(await run(["page-comment", "show", "1", "--json"], place));
    expect(shown).toEqual({ ...(created as object), pageName: "Guide" });

    const replied = ok(
      await run(["page-comment", "reply", "1", "--body", "-", "--json"], place, "Fixed in docs."),
    );
    expect(replied).toMatchObject({
      id: 1,
      comments: [
        { id: 1, author: "ada" },
        { id: 2, threadId: 1, author: null, body: "Fixed in docs." },
      ],
    });

    const listed = ok(await run(["page-comment", "list", "--json"], place));
    expect(listed).toEqual([{ ...(replied as object), pageName: "Guide" }]);

    const resolved = ok(await run(["page-comment", "resolve", "1", "--json"], place));
    expect(resolved).toMatchObject({ id: 1, resolved: true });
    expect(ok(await run(["page-comment", "list", "--json"], place))).toEqual([]);
    expect(
      (
        ok(await run(["page-comment", "list", "--status", "resolved", "--json"], place)) as {
          id: number;
        }[]
      ).map((t) => t.id),
    ).toEqual([1]);
    expect(
      (
        ok(await run(["page-comment", "list", "--status", "all", "--json"], place)) as {
          id: number;
        }[]
      ).map((t) => t.id),
    ).toEqual([1]);

    const reopened = ok(await run(["page-comment", "reopen", "1", "--json"], place));
    expect(reopened).toMatchObject({ id: 1, resolved: false });

    const deleted = ok(await run(["page-comment", "delete", "1", "--json"], place));
    expect(stable(deleted)).toEqual({ deleted: stable(replied) });
    expect(ok(await run(["page-comment", "list", "--status", "all", "--json"], place))).toEqual([]);
  });

  test("--occurrence selects a repeated quote, and list orders per-page detached last and cross-page most recently updated first", async () => {
    const place = await seeded();
    const second = ok(
      await run(
        [
          "page-comment",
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
          "page-comment",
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
        [
          "page-comment",
          "create",
          "Notes",
          "--quote",
          "Keep it short.",
          "--body",
          "Good.",
          "--json",
        ],
        place,
      ),
    );

    // Thread 1 was created on the later paragraph ("token") and thread 2 on the earlier paragraph ("Check the config first.").
    // Per-page list orders attached threads in page order: [2, 1], not creation order [1, 2].
    const onGuideAttached = ok(
      await run(["page-comment", "list", "--page", "Guide", "--json"], place),
    ) as {
      id: number;
    }[];
    expect(onGuideAttached.map((t) => t.id)).toEqual([2, 1]);

    // Reply to thread 1 so it becomes the most recently updated thread across the project.
    ok(await run(["page-comment", "reply", "1", "--body", "Bumped.", "--json"], place));
    const across = ok(await run(["page-comment", "list", "--json"], place)) as {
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
        ["page", "update", "1", "--body", "# Guide\n\nCheck **the config** first.\n", "--json"],
        place,
      ),
    );
    const onGuide = ok(await run(["page-comment", "list", "--page", "Guide", "--json"], place)) as {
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
      ["page-comment", "create", "Guide", "--quote", "token", "--body", "Which?", "--json"],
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

    const hinted = await run(
      ["page-comment", "create", "Guide", "--quote", "**the config**", "--body", "Bold?", "--json"],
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
    expect(stable(added)).toEqual({
      id: 1,
      ticketId: 1,
      author: "ada",
      body: "First note.",
      created: "<time>",
    });

    const second = ok(
      await run(["ticket", "comment", "add", "1", "--body", "Second note.", "--json"], place),
    );
    expect(second).toMatchObject({ id: 2, ticketId: 1, author: null, body: "Second note." });

    expect(ok(await run(["ticket", "show", "1", "--json"], place))).toMatchObject({
      id: 1,
      commentCount: 2,
    });

    const listed = ok(await run(["ticket", "comment", "list", "1", "--json"], place));
    expect(listed).toEqual([added, second]);

    const deleted = ok(await run(["ticket", "comment", "delete", "1", "--json"], place));
    expect(deleted).toEqual({ deleted: added });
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
        [
          "page-comment",
          "create",
          "Notes",
          "--quote",
          "Keep it short.",
          "--body",
          "Anon.",
          "--json",
        ],
        place,
      ),
    );
    expect(anonThread).toMatchObject({ comments: [{ author: null }] });

    // Set user name -> defaults to user name across create, reply, ticket comment add
    ok(await run(["settings", "set", "name", "Grace", "--scope", "user", "--json"], place));
    const namedThread = ok(
      await run(
        [
          "page-comment",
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
      await run(["page-comment", "reply", "1", "--body", "Me too.", "--json"], place),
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
    expect((await run(["page-comment", "list"], place)).stdout).toBe("no comments\n");
    expect((await run(["ticket", "comment", "list", "1"], place)).stdout).toBe("no comments\n");

    expect(
      (
        await run(
          [
            "page-comment",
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
      (await run(["page-comment", "reply", "1", "--body", "Fixed."], place)).stdout,
    ).toMatchInlineSnapshot(`
      "replied to thread 1
      "
    `);

    expect(stableText((await run(["page-comment", "list"], place)).stdout)).toMatchInlineSnapshot(`
      "1  open  Guide  "Check the config first."  2 comments  <time>
      "
    `);

    expect(
      stableText((await run(["page-comment", "show", "1"], place)).stdout),
    ).toMatchInlineSnapshot(`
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

    expect((await run(["page-comment", "resolve", "1"], place)).stdout).toMatchInlineSnapshot(`
      "resolved thread 1
      "
    `);
    expect((await run(["page-comment", "reopen", "1"], place)).stdout).toMatchInlineSnapshot(`
      "reopened thread 1
      "
    `);
    expect((await run(["page-comment", "delete", "1"], place)).stdout).toMatchInlineSnapshot(`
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
          "page-comment",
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

    const list = await run(["page-comment", "list"], place);
    const show = await run(["page-comment", "show", "1"], place);
    const ticketList = await run(["ticket", "comment", "list", "1"], place);
    for (const result of [list, show, ticketList]) {
      expect(result.exitCode).toBe(0);
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    expect(list.stdout).toContain("Quote text");
    expect(show.stdout).toContain("Quote text");
    expect(show.stdout).toContain("Evil author");
    expect(show.stdout).toContain("Body text");
    expect(ticketList.stdout).toContain("Evil author");
    expect(ticketList.stdout).toContain("Body text");

    const listJson = await run(["page-comment", "list", "--json"], place);
    expect(listJson.stdout).not.toContain("\x1b");
    expect(listJson.stdout).toContain("Quote\\u001b]52;c;SGVsbG8=\\u0007\\u001b[31m text");
    const json = await run(["page-comment", "show", "1", "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("\\u001b]52");
    expect(json.stdout).toContain("Quote\\u001b]52;c;SGVsbG8=\\u0007\\u001b[31m text");
  });
});

type Row = ErrorRow<"none">;

const ERROR_ROWS: readonly Row[] = [
  {
    name: "page-comment show: bad id",
    argv: () => ["page-comment", "show", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "page-comment show: bad id with no project",
    argv: () => ["page-comment", "show", "0"],
    code: "usage",
    argument: "id",
    place: "none",
  },
  {
    name: "page-comment create: bad --occurrence",
    argv: () => [
      "page-comment",
      "create",
      "Guide",
      "--quote",
      "token",
      "--occurrence",
      "1.5",
      "--body",
      "x",
    ],
    code: "usage",
    flag: "--occurrence",
  },
  {
    name: "page-comment create: bad --occurrence with no project",
    argv: () => [
      "page-comment",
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
    name: "page-comment reply: bad id",
    argv: () => ["page-comment", "reply", "0", "--body", "x"],
    code: "usage",
    argument: "id",
  },
  {
    name: "page-comment resolve: bad id",
    argv: () => ["page-comment", "resolve", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "page-comment reopen: bad id",
    argv: () => ["page-comment", "reopen", "abc"],
    code: "usage",
    argument: "id",
  },
  {
    name: "page-comment delete: bad id",
    argv: () => ["page-comment", "delete", "abc"],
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

  {
    name: "page-comment list: missing --page",
    argv: () => ["page-comment", "list", "--page", "Missing"],
    code: "not-found",
  },
  {
    name: "page-comment show: missing thread",
    argv: () => ["page-comment", "show", "99"],
    code: "not-found",
  },
  {
    name: "page-comment create: missing page",
    argv: () => ["page-comment", "create", "Missing", "--quote", "x", "--body", "y"],
    code: "not-found",
  },
  {
    name: "page-comment reply: missing thread",
    argv: () => ["page-comment", "reply", "99", "--body", "x"],
    code: "not-found",
  },
  {
    name: "page-comment resolve: missing thread",
    argv: () => ["page-comment", "resolve", "99"],
    code: "not-found",
  },
  {
    name: "page-comment reopen: missing thread",
    argv: () => ["page-comment", "reopen", "99"],
    code: "not-found",
  },
  {
    name: "page-comment delete: missing thread",
    argv: () => ["page-comment", "delete", "99"],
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
    name: "page-comment list: invalid --status",
    argv: () => ["page-comment", "list", "--status", "closed"],
    code: "validation",
    rule: "unknown-thread-status",
  },
  {
    name: "page-comment create: empty quote",
    argv: () => ["page-comment", "create", "Guide", "--quote", "   ", "--body", "x"],
    code: "validation",
    rule: "comment-quote",
  },
  {
    name: "page-comment create: quote not found",
    argv: () => ["page-comment", "create", "Guide", "--quote", "no such phrase", "--body", "x"],
    code: "validation",
    rule: "quote-not-found",
  },
  {
    name: "page-comment create: cross-block quote",
    argv: () => [
      "page-comment",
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
    name: "page-comment create: ambiguous quote",
    argv: () => ["page-comment", "create", "Guide", "--quote", "token", "--body", "x"],
    code: "validation",
    rule: "quote-ambiguous",
  },
  {
    name: "page-comment create: out-of-range --occurrence",
    argv: () => [
      "page-comment",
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
    name: "page-comment create: empty body",
    argv: () => [
      "page-comment",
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
    name: "page-comment create: invalid author",
    argv: () => [
      "page-comment",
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
    name: "page-comment create: non-UTF-8 body",
    argv: () => [
      "page-comment",
      "create",
      "Guide",
      "--quote",
      "Check the config first.",
      "--body",
      "-",
    ],
    stdin: new Uint8Array([0xff, 0xfe]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "page-comment reply: empty body",
    argv: () => ["page-comment", "reply", "1", "--body", "  "],
    code: "validation",
    rule: "comment-body",
  },
  {
    name: "page-comment reply: invalid author",
    argv: () => ["page-comment", "reply", "1", "--body", "x", "--author", "a\nb"],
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
];

describe("every error path", () => {
  let project: Place;
  let none: Place;

  beforeAll(async () => {
    project = await seeded();
    ok(
      await run(
        [
          "page-comment",
          "create",
          "Notes",
          "--quote",
          "Keep it short.",
          "--body",
          "Seeded.",
          "--json",
        ],
        project,
      ),
    );
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project);
  });
});

describe("a nested page", () => {
  test("is commented on and filtered by its path, not its name alone", async () => {
    const place = await newProject();
    ok(await run(["page-folder", "create", "guides", "--json"], place));
    ok(
      await run(
        ["page", "create", "Install", "--folder", "guides", "--body", "Run the setup.", "--json"],
        place,
      ),
    );
    const created = ok(
      await run(
        [
          "page-comment",
          "create",
          "GUIDES/install",
          "--quote",
          "setup",
          "--body",
          "Which?",
          "--json",
        ],
        place,
      ),
    );
    expect(created).toMatchObject({ pageId: 1 });
    const listed = ok(
      await run(["page-comment", "list", "--page", "guides/Install", "--json"], place),
    ) as unknown[];
    expect(listed).toHaveLength(1);
    for (const argv of [
      ["page-comment", "create", "Install", "--quote", "setup", "--body", "Which?"],
      ["page-comment", "list", "--page", "Install"],
      ["page-comment", "list", "--page", "1"],
    ]) {
      await expectErrorRow({ name: argv.join(" "), argv: () => argv, code: "not-found" }, place);
    }
  });
});
