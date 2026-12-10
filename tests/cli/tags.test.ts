import { beforeAll, describe, expect, test } from "bun:test";
import { type ErrorRow, expectErrorRow, newProject, ok, type Place, run } from "./project-calls.ts";

interface Ticket {
  readonly id: number;
  readonly tags: readonly string[];
  readonly etag: string;
}

async function tickets(place: Place): Promise<Ticket[]> {
  return ok(await run(["ticket", "list", "--json"], place)) as Ticket[];
}

async function tagsById(place: Place): Promise<Record<number, readonly string[]>> {
  return Object.fromEntries((await tickets(place)).map((t) => [t.id, t.tags]));
}

/** Tickets 1 and 3 tagged cli, 2 tagged tui, 3 docs too. */
async function tagged(): Promise<Place> {
  const place = await newProject();
  for (const tags of [["cli"], ["tui"], ["CLI", "docs"]]) {
    const flags = tags.flatMap((tag) => ["--tag", tag]);
    ok(await run(["ticket", "create", "--title", "T", ...flags, "--json"], place));
  }
  return place;
}

describe("the JSON contract", () => {
  test("list returns every tag with its ticket count, sorted by name", async () => {
    const place = await tagged();
    expect(ok(await run(["tag", "list", "--json"], place))).toEqual([
      { name: "cli", tickets: 2 },
      { name: "docs", tickets: 1 },
      { name: "tui", tickets: 1 },
    ]);
    expect(ok(await run(["tag", "list", "--json"], await newProject()))).toEqual([]);
  });

  test("rename cli tools gives every ticket tagged cli the tag tools instead", async () => {
    const place = await tagged();
    const before = await tickets(place);
    const rename = ok(await run(["tag", "rename", "CLI", "tools", "--json"], place));
    expect(rename).toEqual({
      previousName: "cli",
      tag: { name: "tools", tickets: 2 },
      changedTicketIds: [1, 3],
      changedPlanIds: [],
    });
    expect(await tagsById(place)).toEqual({ 1: ["tools"], 2: ["tui"], 3: ["docs", "tools"] });
    const after = await tickets(place);
    expect(after.map((t, n) => t.etag !== before[n]?.etag)).toEqual([true, false, true]);
    expect(ok(await run(["ticket", "list", "--tag", "cli", "--json"], place))).toEqual([]);
  });

  test("delete cli takes the tag off every ticket that has it", async () => {
    const place = await tagged();
    const deletion = ok(await run(["tag", "delete", "cli", "--json"], place));
    expect(deletion).toEqual({
      deleted: { name: "cli", tickets: 2 },
      changedTicketIds: [1, 3],
    });
    expect(await tagsById(place)).toEqual({ 1: [], 2: ["tui"], 3: ["docs"] });
    const names = (ok(await run(["tag", "list", "--json"], place)) as { name: string }[]).map(
      (t) => t.name,
    );
    expect(names).toEqual(["docs", "tui"]);
  });
});

describe("human-readable output", () => {
  test("list, rename and delete", async () => {
    const place = await tagged();
    expect((await run(["tag", "list"], place)).stdout).toBe(
      "cli   2 tickets\ndocs  1 ticket\ntui   1 ticket\n",
    );
    expect((await run(["tag", "rename", "CLI", "tools"], place)).stdout).toBe(
      "renamed tag cli to tools\n2 tickets changed: 1, 3\nno plan changed\n",
    );
    expect((await run(["tag", "rename", "TOOLS", "tools"], place)).stdout).toBe(
      "tag tools already has that name: no change\n",
    );
    expect((await run(["tag", "rename", "tools", "Tools"], place)).stdout).toBe(
      "renamed tag tools to Tools\n2 tickets changed: 1, 3\nno plan changed\n",
    );
    expect((await run(["tag", "delete", "TUI"], place)).stdout).toBe(
      "deleted tag tui\n1 ticket changed: 2\n",
    );
    expect((await run(["tag", "list"], await newProject())).stdout).toBe("no tags\n");
  });
});

const ERROR_ROWS: readonly ErrorRow[] = [
  { name: "rename: no such tag", argv: () => ["tag", "rename", "nope", "x"], code: "not-found" },
  { name: "delete: no such tag", argv: () => ["tag", "delete", "nope"], code: "not-found" },
  {
    name: "rename: to an invalid name",
    argv: () => ["tag", "rename", "cli", " "],
    code: "validation",
    rule: "tag-name",
  },
  {
    name: "rename: to a name in use, in another case",
    argv: () => ["tag", "rename", "cli", "TUI"],
    code: "name-taken",
  },
];

describe("every error path", () => {
  let project: Place;
  let before: Ticket[];

  beforeAll(async () => {
    project = await tagged();
    before = await tickets(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, project);
  });

  test("leave the tags and tickets as they were", async () => {
    expect(await tickets(project)).toEqual(before);
  });
});

describe("tag names", () => {
  test("a bad new name never reaches an error message", async () => {
    const place = await tagged();
    for (const json of [[], ["--json"]]) {
      const result = await run(["tag", "rename", "cli", "ZZMARKER\x07", ...json], place);
      expect(result.exitCode).toBe(1);
      expect(result.stderr).not.toContain("ZZMARKER");
    }
  });
});

describe("the plans a tag rename rewrites", () => {
  test("are listed, and their filters name the tag by its new name", async () => {
    const place = await tagged();
    ok(
      await run(
        ["plan", "create", "Tagged", "--filter", 'tag in ("CLI", "docs")', "--json"],
        place,
      ),
    );
    ok(await run(["plan", "create", "Other", "--filter", 'tag = "tui"', "--json"], place));
    expect((await run(["tag", "rename", "cli", "tools"], place)).stdout).toBe(
      "renamed tag cli to tools\n2 tickets changed: 1, 3\n1 plan changed: 1\n",
    );
    expect(ok(await run(["plan", "list", "--json"], place))).toMatchObject([
      { name: "Other", filter: 'tag = "tui"' },
      { name: "Tagged", filter: 'tag in ("tools", "docs")', tickets: 2 },
    ]);
  });
});
