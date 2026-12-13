import { beforeAll, describe, expect, test } from "bun:test";
import {
  type ErrorRow,
  expectErrorRow,
  newProject,
  noProject,
  ok,
  oneDocument,
  type Place,
  run,
} from "./project-calls.ts";

interface Match {
  readonly line: number | null;
  readonly from?: number;
  readonly to?: number;
  readonly trail?: string[];
  readonly text: string;
}

interface Item {
  readonly kind: string;
  readonly id: number;
  readonly hits: number;
  readonly matches: Match[];
  readonly [field: string]: unknown;
}

interface Found {
  readonly query: string;
  readonly terms: { term: string; items: number }[];
  readonly total: { items: number; hits: number };
  readonly shown: { items: number; hits: number; offset: number };
  readonly cut?: Record<string, { items: number; hits: number }>;
  readonly next?: { offset?: number; perItem?: number };
  readonly results: Item[];
}

const INSTALL = [
  "# Install",
  "",
  "## Linux",
  "apt install hacopa",
  "then linux again",
  "",
  "## Windows",
  "no linux here",
].join("\n");

/**
 * Ticket 1 "Linux support" (To do) with a description; ticket 2 "Other" (Done) with a comment;
 * guides/Install and guides/setup/Setup, Home at the top, attic/Old archived; a resolved thread on
 * guides/Install with a reply.
 */
async function project(): Promise<Place> {
  const place = await newProject();
  ok(await run(["page-folder", "create", "guides/setup", "--json"], place));
  const attic = ok(await run(["page-folder", "create", "attic", "--json"], place)) as {
    id: number;
  };
  ok(
    await run(
      ["ticket", "create", "--title", "Linux support", "--description", "-", "--json"],
      place,
      "Intro\n\n## Plan\nbuild for Linux and macOS\n",
    ),
  );
  ok(await run(["ticket", "create", "--title", "Other", "--status", "Done", "--json"], place));
  ok(
    await run(["ticket", "comment", "add", "2", "--body", "-", "--json"], place, "linux arm too?"),
  );
  ok(
    await run(
      ["page", "create", "Install", "--folder", "guides", "--body", "-", "--json"],
      place,
      INSTALL,
    ),
  );
  ok(
    await run(
      ["page", "create", "Setup", "--folder", "guides/setup", "--body", "-", "--json"],
      place,
      "Set up linux first.",
    ),
  );
  ok(await run(["page", "create", "Home", "--body", "-", "--json"], place, "Welcome, windows."));
  ok(
    await run(
      ["page", "create", "Old", "--folder", "attic", "--body", "-", "--json"],
      place,
      "old linux notes",
    ),
  );
  const thread = ok(
    await run(
      [
        "page-comment",
        "create",
        "guides/Install",
        "--quote",
        "no linux here",
        "--body",
        "-",
        "--json",
      ],
      place,
      "Is linux really out?",
    ),
  ) as { id: number };
  ok(
    await run(
      ["page-comment", "reply", String(thread.id), "--body", "-", "--json"],
      place,
      "Yes, linux is out.",
    ),
  );
  ok(await run(["page-comment", "resolve", String(thread.id), "--json"], place));
  ok(await run(["page-folder", "archive", String(attic.id), "--json"], place));
  return place;
}

let place: Place;

beforeAll(async () => {
  place = await project();
});

async function search(...argv: string[]): Promise<Found> {
  return ok(await run(["search", ...argv, "--json"], place)) as Found;
}

const keys = (found: Found) => found.results.map((item) => `${item.kind} ${item.id}`);

describe("the JSON contract", () => {
  test("items grouped with their matches and what names their place", async () => {
    const found = await search("linux", "--per-item", "9");
    expect(found).toMatchObject({
      query: "linux",
      terms: [{ term: "linux", items: 6 }],
      total: { items: 6, hits: 9 },
      shown: { items: 6, hits: 9, offset: 0 },
    });
    expect(found).not.toHaveProperty("cut");
    expect(found).not.toHaveProperty("next");
    const byKey = new Map(found.results.map((item) => [`${item.kind} ${item.id}`, item]));
    expect(byKey.get("ticket 1")).toEqual({
      kind: "ticket",
      id: 1,
      title: "Linux support",
      status: "To do",
      hits: 2,
      matches: [
        { line: null, text: "Linux support" },
        { line: 4, trail: ["Plan"], text: "build for Linux and macOS" },
      ],
    });
    expect(byKey.get("page 1")).toEqual({
      kind: "page",
      id: 1,
      title: "guides/Install",
      folder: "guides",
      hits: 3,
      matches: [
        { line: 3, trail: ["Install"], text: "## Linux" },
        { line: 5, trail: ["Install", "Linux"], text: "then linux again" },
        { line: 8, trail: ["Install", "Windows"], text: "no linux here" },
      ],
    });
    expect(byKey.get("ticket-comment 1")).toEqual({
      kind: "ticket-comment",
      id: 1,
      ticket: 2,
      ticketTitle: "Other",
      status: "Done",
      hits: 1,
      matches: [{ line: 1, text: "linux arm too?" }],
    });
    expect(byKey.get("page-comment 2")).toMatchObject({
      kind: "page-comment",
      thread: 1,
      page: 1,
      pagePath: "guides/Install",
      resolved: true,
      matches: [{ line: 1, text: "Yes, linux is out." }],
    });
    expect(byKey.get("page-comment 2")).not.toHaveProperty("title");
    expect(byKey.has("page 4")).toBe(false);
  });

  test("the query is the rest of the line; items holding every word come first", async () => {
    const found = await search("windows", "LINUX");
    expect(found.query).toBe("windows LINUX");
    expect(found.terms).toEqual([
      { term: "windows", items: 2 },
      { term: "linux", items: 6 },
    ]);
    expect(keys(found)[0]).toBe("page 1");
    expect(found.total.items).toBe(7);
  });

  test("a word after -- may start with a dash", async () => {
    const found = ok(await run(["search", "--json", "--", "--linux"], place));
    expect(found).toMatchObject({ query: "--linux", total: { items: 0, hits: 0 }, results: [] });
  });

  test("no match is an empty result, not an error", async () => {
    const result = await run(["search", "nothing-here", "--json"], place);
    expect(result.exitCode).toBe(0);
    expect(oneDocument(result.stdout)).toEqual({
      query: "nothing-here",
      terms: [{ term: "nothing-here", items: 0 }],
      total: { items: 0, hits: 0 },
      shown: { items: 0, hits: 0, offset: 0 },
      results: [],
    });
    expect((await run(["search", "nothing", "zilch"], place)).stdout).toBe(
      "no matches for nothing zilch\n",
    );
  });
});

describe("filters", () => {
  test("--in keeps one kind; comments are both kinds", async () => {
    expect(keys(await search("linux", "--in", "tickets"))).toEqual(["ticket 1"]);
    expect(keys(await search("linux", "--in", "pages")).sort()).toEqual(["page 1", "page 2"]);
    expect(keys(await search("linux", "--in", "comments")).sort()).toEqual([
      "page-comment 1",
      "page-comment 2",
      "ticket-comment 1",
    ]);
  });

  test("--folder keeps that folder, the folders below and their threads, and no tickets", async () => {
    expect(keys(await search("linux", "--folder", "GUIDES")).sort()).toEqual([
      "page 1",
      "page 2",
      "page-comment 1",
      "page-comment 2",
    ]);
    expect(keys(await search("linux", "--folder", "guides/setup"))).toEqual(["page 2"]);
    expect(keys(await search("linux", "--in", "comments", "--folder", "guides")).sort()).toEqual([
      "page-comment 1",
      "page-comment 2",
    ]);
  });

  test("--status keeps the tickets in it and their comments, and no pages", async () => {
    expect(keys(await search("linux", "--status", "done"))).toEqual(["ticket-comment 1"]);
    expect(keys(await search("linux", "--status", "To do"))).toEqual(["ticket 1"]);
  });

  test("--include-archived adds archived pages, marked", async () => {
    const found = await search("old", "--include-archived");
    expect(found.results).toEqual([
      expect.objectContaining({ kind: "page", id: 4, title: "attic/Old", archived: true }),
    ]);
    expect((await search("old")).results).toEqual([]);
  });
});

describe("caps and reading on", () => {
  test("cut counts what was left out per kind, and next reads on", async () => {
    const first = await search("linux", "--per-item", "1", "--limit", "2");
    expect(first.shown).toEqual({ items: 2, hits: 2, offset: 0 });
    expect(first.total).toEqual({ items: 6, hits: 9 });
    expect(first.next).toEqual({ offset: 2, perItem: 3 });
    expect(Object.values(first.cut ?? {}).reduce((sum, kind) => sum + kind.hits, 0)).toBe(7);
    const second = await search("linux", "--per-item", "1", "--limit", "2", "--offset", "2");
    expect(second.shown.offset).toBe(2);
    expect(keys(second)).not.toContain(keys(first)[0]);
    expect(second.next).toEqual({ offset: 4, perItem: 3 });
    const last = await search("linux", "--per-item", "1", "--offset", "5");
    expect(last.results).toHaveLength(1);
    expect(last.next).toEqual({ perItem: 3 });
    const every = await search("linux", "--per-item", "3", "--offset", "5");
    expect(every).not.toHaveProperty("next");
    const past = await search("linux", "--offset", "99");
    expect(past.results).toEqual([]);
    expect(past.cut).toBeDefined();
  });

  test("the per-item cap is 3 and the total 20 by default", async () => {
    const own = await newProject();
    const body = Array.from({ length: 5 }, (_, line) => `capword ${line}`).join("\n");
    for (let page = 1; page <= 8; page += 1) {
      ok(await run(["page", "create", `Cap ${page}`, "--body", "-", "--json"], own, body));
    }
    const found = ok(await run(["search", "capword", "--json"], own)) as Found;
    expect(found.total).toEqual({ items: 8, hits: 40 });
    expect(found.results[0]?.hits).toBe(5);
    expect(found.results[0]?.matches).toHaveLength(3);
    expect(found.shown.hits).toBe(20);
    expect(found.next).toEqual({ offset: 20, perItem: 5 });
    const text = (await run(["search", "capword"], own)).stdout;
    expect(text).toContain("--offset 20 for more\n--per-item 5 for the 16 hits past 3 per item\n");
  });

  test("--paragraph shows each paragraph once, with its lines", async () => {
    const found = await search("linux", "--in", "pages", "--folder", "guides", "--paragraph");
    expect(found.results.find((item) => item.id === 1)?.matches).toEqual([
      {
        line: 3,
        from: 3,
        to: 5,
        trail: ["Install"],
        text: "## Linux\napt install hacopa\nthen linux again",
      },
      { line: 8, from: 7, to: 8, trail: ["Install", "Windows"], text: "## Windows\nno linux here" },
    ]);
    expect(found.results.find((item) => item.id === 1)?.hits).toBe(3);
  });
});

describe("text", () => {
  test("help shows the query as the rest of the line", async () => {
    const help = await run(["search", "--help"], place);
    expect(help.stdout).toStartWith("Usage: hacopa search <query>... [--in <kind>]");
    const json = ok(await run(["search", "--help", "--json"], place)) as { args: object[] };
    expect(json.args).toEqual([expect.objectContaining({ name: "query", rest: true })]);
  });

  test("an item line, a line per hit, and the totals", async () => {
    const result = await run(["search", "linux", "--in", "tickets"], place);
    expect(result.stdout).toBe(
      [
        "ticket 1  Linux support  [To do]  2 hits",
        "  title  Linux support",
        "  4  Plan: build for Linux and macOS",
        "",
        "1 item, 2 hits",
        "read more: page show <id> --lines a-b, ticket show <id> --lines a-b, page-comment show <thread>, ticket comment list <ticket>",
        "",
      ].join("\n"),
    );
  });

  test("comments name their ticket or page, and a cut says how to read on", async () => {
    const text = (await run(["search", "linux", "--in", "comments", "--limit", "2"], place)).stdout;
    expect(text).toContain("ticket-comment 1  on #2 Other  [Done]  1 hit\n  1  linux arm too?");
    expect(text).toMatch(/page-comment \d {2}on guides\/Install, thread 1, resolved {2}1 hit/);
    expect(text).toContain("3 items, 3 hits; shown 2 items, 2 hits");
    expect(text).toContain("left out: ");
    expect(text).toContain("--offset 2 for more");
  });

  test("a paragraph is indented under its lines and trail", async () => {
    const text = (await run(["search", "macos", "--paragraph"], place)).stdout;
    expect(text).toContain("  3-4  Plan\n    ## Plan\n    build for Linux and macOS\n");
  });
});

type Row = ErrorRow<"none">;

const usage = (name: string, argv: string[], flag?: string): Row => ({
  name,
  argv: () => ["search", ...argv],
  code: "usage",
  place: "none",
  ...(flag === undefined ? {} : { flag }),
});

const ERROR_ROWS: readonly Row[] = [
  usage("no query", []),
  usage("--in outside its choices", ["x", "--in", "plans"], "--in"),
  ...["0", "-1", "x", "1.5", ""].map((value) =>
    usage(`--per-item ${JSON.stringify(value)}`, ["x", "--per-item", value], "--per-item"),
  ),
  ...["0", "x"].map((value) =>
    usage(`--limit ${JSON.stringify(value)}`, ["x", "--limit", value], "--limit"),
  ),
  ...["-1", "01", "x"].map((value) =>
    usage(`--offset ${JSON.stringify(value)}`, ["x", "--offset", value], "--offset"),
  ),
  usage("--folder with --status", ["x", "--folder", "a", "--status", "b"]),
  usage("--in tickets with --folder", ["x", "--in", "tickets", "--folder", "a"]),
  usage("--in pages with --status", ["x", "--in", "pages", "--status", "b"]),
  { name: "a blank query", argv: () => ["search", " "], code: "validation", rule: "search-query" },
  {
    name: "an unknown folder",
    argv: () => ["search", "x", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "an unknown status",
    argv: () => ["search", "x", "--status", "nope"],
    code: "validation",
    rule: "unknown-status",
  },
];

describe("every error path", () => {
  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? noProject(place) : place);
  });

  test("a clash names both flags", async () => {
    const result = await run(
      ["search", "x", "--folder", "a", "--status", "b", "--json"],
      noProject(place),
    );
    expect(oneDocument(result.stderr)).toMatchObject({
      error: { code: "usage", details: { flags: ["--folder", "--status"] } },
    });
  });
});
