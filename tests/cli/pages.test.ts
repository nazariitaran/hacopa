import { beforeAll, describe, expect, test } from "bun:test";
import {
  databaseHash,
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

interface Page {
  readonly id: number;
  readonly name: string;
  readonly folder: string | null;
  readonly body?: string | null;
  readonly etag: string;
  readonly updated: string;
  readonly openThreads?: number;
}

async function showPage(place: Place, name: string): Promise<Page> {
  return ok(await run(["page", "show", name, "--json"], place)) as Page;
}

/** A page as list and delete return it. */
function withoutBody({ body: _, ...page }: Page): Omit<Page, "body"> {
  return page;
}

/** Folders guides and guides/setup; Install in guides, Setup in guides/setup, Home at the top. */
async function pages(): Promise<Place> {
  const place = await newProject();
  ok(await run(["page-folder", "create", "guides/setup", "--json"], place));
  ok(await run(["page", "create", "Install", "--folder", "guides", "--json"], place));
  ok(await run(["page", "create", "Setup", "--folder", "GUIDES/Setup", "--json"], place));
  ok(await run(["page", "create", "Home", "--body", "-", "--json"], place, "Welcome\n"));
  return place;
}

describe("the JSON contract", () => {
  test("create, show, list, update, rename, move and delete", async () => {
    const place = await newProject();
    ok(await run(["page-folder", "create", "guides", "--json"], place));
    const created = ok(
      await run(
        ["page", "create", "Install", "--folder", "Guides", "--body", "-", "--json"],
        place,
        "# Install\n\nRun it.\n",
      ),
    ) as Page;
    expect(stable(created)).toEqual({
      id: 1,
      name: "Install",
      folder: "guides",
      body: "# Install\n\nRun it.\n",
      created: "<time>",
      updated: "<time>",
      etag: "<etag>",
      archived: false,
    });
    const empty = ok(await run(["page", "create", "Notes", "--json"], place));
    expect(empty).toMatchObject({ id: 2, name: "Notes", folder: null, body: null });

    const shown = { ...created, openThreads: 0 };
    expect(ok(await run(["page", "show", "GUIDES/install", "--json"], place))).toEqual(shown);
    expect(ok(await run(["page", "show", "1", "--json"], place))).toEqual(shown);

    expect(ok(await run(["page", "list", "--json"], place))).toEqual([
      withoutBody(created),
      withoutBody(empty as Page),
    ]);

    const updated = ok(
      await run(
        ["page", "update", "1", "--body", "-", "--if-match", created.etag, "--json"],
        place,
        "# Install\n\nRun it twice.\n",
      ),
    ) as Page;
    expect(updated).toMatchObject({ id: 1, name: "Install", body: "# Install\n\nRun it twice.\n" });
    expect(updated.etag).not.toBe(created.etag);
    expect(updated.updated > created.updated).toBe(true);

    const renamed = ok(
      await run(["page", "rename", "2", "Release notes", "--json"], place),
    ) as Page;
    expect(renamed).toMatchObject({ id: 2, name: "Release notes", folder: null });

    const moved = ok(
      await run(["page", "move", "2", "--folder", "guides", "--json"], place),
    ) as Page;
    expect(moved).toMatchObject({ id: 2, name: "Release notes", folder: "guides" });
    expect([moved.etag, moved.updated]).toEqual([renamed.etag, renamed.updated]);

    const deletion = ok(await run(["page", "delete", "1", "--json"], place));
    expect(deletion).toEqual({ deleted: withoutBody(updated) });
    expect(ok(await run(["page", "list", "--json"], place))).toMatchObject([
      { name: "Release notes", folder: "guides" },
    ]);
  });

  test("list is in tree order; --folder keeps that folder and the folders below it", async () => {
    const place = await pages();
    const names = async (...flags: string[]) =>
      (ok(await run(["page", "list", "--json", ...flags], place)) as Page[]).map((p) => [
        p.folder,
        p.name,
      ]);
    expect(await names()).toEqual([
      ["guides/setup", "Setup"],
      ["guides", "Install"],
      [null, "Home"],
    ]);
    expect(await names("--folder", "Guides")).toEqual([
      ["guides/setup", "Setup"],
      ["guides", "Install"],
    ]);
    expect(await names("--folder", "guides/SETUP")).toEqual([["guides/setup", "Setup"]]);
    expect(await names("--folder", "")).toEqual(await names());
    const listed = ok(await run(["page", "list", "--json"], place)) as Page[];
    expect(listed.every((page) => !("body" in page))).toBe(true);
    expect(ok(await run(["page", "list", "--json"], await newProject()))).toEqual([]);
  });

  test('update --body "" empties the page, and a move to "" goes to the top level', async () => {
    const place = await pages();
    const emptied = ok(await run(["page", "update", "3", "--body", "", "--json"], place));
    expect(emptied).toMatchObject({ name: "Home", body: null });
    const moved = ok(await run(["page", "move", "2", "--folder", "", "--json"], place));
    expect(moved).toMatchObject({ name: "Setup", folder: null });
  });

  test("a rename to the same name, or a move to the same folder, changes nothing", async () => {
    const place = await pages();
    const { openThreads: _, ...before } = await showPage(place, "guides/Install");
    expect(ok(await run(["page", "rename", "1", "Install", "--json"], place))).toEqual(before);
    expect(ok(await run(["page", "move", "1", "--folder", "GUIDES", "--json"], place))).toEqual(
      before,
    );
    const recased = ok(await run(["page", "rename", "1", "INSTALL", "--json"], place)) as Page;
    expect(recased.name).toBe("INSTALL");
    expect(recased.etag).not.toBe(before.etag);
  });

  test("a 1 MB body on stdin comes back byte for byte from page show --json", async () => {
    const place = await newProject();
    const piece = "﻿line one\r\n\ttab, ünïcödé, 漢字, 🙂\n";
    const body = piece.repeat(Math.ceil(1_048_576 / piece.length)).slice(0, 1_048_576);
    const bytes = new TextEncoder().encode(body);
    ok(await run(["page", "create", "Big", "--body", "-", "--json"], place, bytes));
    const shown = await showPage(place, "big");
    expect(new TextEncoder().encode(shown.body ?? "")).toEqual(bytes);
    const changed = `${body}more\n`;
    ok(await run(["page", "update", "1", "--body", "-", "--json"], place, changed));
    expect((await showPage(place, "Big")).body).toBe(changed);
  });

  test("update --if-match with a stale etag fails with conflict and leaves the file as it was", async () => {
    const place = await pages();
    const loaded = await showPage(place, "Home");
    ok(await run(["page", "update", "3", "--body", "Changed", "--json"], place));
    const before = databaseHash(place.home);
    const stale = await run(
      ["page", "update", "3", "--body", "-", "--if-match", loaded.etag, "--json"],
      place,
      "Lost",
    );
    expect([stale.exitCode, stale.stdout]).toEqual([1, ""]);
    expect(oneDocument(stale.stderr)).toMatchObject({
      error: { code: "conflict", details: { ifEtag: loaded.etag } },
    });
    expect(databaseHash(place.home)).toBe(before);
    expect((await showPage(place, "Home")).body).toBe("Changed");
  });
});

describe("open threads", () => {
  test("page show counts the open threads, with and without --lines", async () => {
    const place = await pages();
    const show = async (...flags: string[]) => {
      const json = ok(await run(["page", "show", "Home", "--json", ...flags], place));
      const text = (await run(["page", "show", "Home", ...flags], place)).stdout;
      return { openThreads: (json as { openThreads: number }).openThreads, text };
    };
    expect(await show()).toEqual({ openThreads: 0, text: "Welcome\n" });
    for (const body of ["Why?", "Since when?", "Who?"]) {
      const argv = ["page-comment", "create", "Home", "--quote", "Welcome", "--body", body];
      ok(await run([...argv, "--json"], place));
    }
    ok(await run(["page-comment", "resolve", "3", "--json"], place));
    expect(await show()).toEqual({ openThreads: 2, text: "threads   2 open\n\nWelcome\n" });
    expect(await show("--lines", "1")).toEqual({
      openThreads: 2,
      text: "threads   2 open\n\nlines 1-1 of 1\nWelcome\n",
    });
    const lines = ok(await run(["page", "show", "Home", "--lines", "1", "--json"], place));
    expect(lines).toMatchObject({ body: "Welcome", openThreads: 2, lines: { from: 1, total: 1 } });
    expect((await run(["page", "show", "guides/Install", "--json"], place)).stdout).toContain(
      '"openThreads":0',
    );

    // Emptying the body detaches the open threads; they still count.
    ok(await run(["page", "update", "3", "--body", "", "--json"], place));
    expect(await show()).toEqual({ openThreads: 2, text: "threads   2 open\n" });
    for (const id of ["1", "2"]) ok(await run(["page-comment", "resolve", id, "--json"], place));
    expect(await show()).toEqual({ openThreads: 0, text: "" });
  });
});

describe("human-readable output", () => {
  test("show, list, create, update, rename, move and delete", async () => {
    const place = await pages();
    expect((await run(["page", "show", "home"], place)).stdout).toBe("Welcome\n");
    expect(
      (await run(["page", "update", "3", "--body", "-"], place, "# Home\n\n- one\n- two")).stdout,
    ).toMatchInlineSnapshot(`
      "wrote the body of page Home
      "
    `);
    expect((await run(["page", "show", "home"], place)).stdout).toMatchInlineSnapshot(`
      "# Home

      - one
      - two
      "
    `);
    expect(
      (await run(["page", "create", "Notes", "--folder", "guides/setup"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "created page 4: Notes in guides/setup
      "
    `);
    expect((await run(["page", "create", "Top"], place)).stdout).toMatchInlineSnapshot(`
      "created page 5: Top at the top level
      "
    `);
    expect((await run(["page", "show", "Top"], place)).stdout).toBe("");
    expect(stableText((await run(["page", "list"], place)).stdout)).toMatchInlineSnapshot(`
      "4  guides/setup  Notes    <time>
      2  guides/setup  Setup    <time>
      1  guides        Install  <time>
      3  -             Home     <time>
      5  -             Top      <time>
      "
    `);
    expect(
      stableText((await run(["page", "list", "--folder", "guides/setup"], place)).stdout),
    ).toMatchInlineSnapshot(`
      "4  guides/setup  Notes  <time>
      2  guides/setup  Setup  <time>
      "
    `);
    expect(
      (await run(["page", "rename", "4", "Release notes"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "renamed the page to Release notes
      "
    `);
    expect(
      (await run(["page", "move", "4", "--folder", "guides"], place)).stdout,
    ).toMatchInlineSnapshot(`
      "moved page Release notes to guides
      "
    `);
    expect((await run(["page", "move", "4", "--folder", ""], place)).stdout).toMatchInlineSnapshot(`
      "moved page Release notes to the top level
      "
    `);
    expect((await run(["page", "delete", "4"], place)).stdout).toMatchInlineSnapshot(`
      "deleted page Release notes
      "
    `);
    expect((await run(["page", "list"], await newProject())).stdout).toBe("no pages\n");
  });

  // The name rule refuses control characters, so the escape is written to the database directly.
  test("a name and a body holding escape sequences print with no ESC byte", async () => {
    const place = await pages();
    const name = "Evil\x1b]52;c;SGVsbG8=\x07 page";
    const body = "Body\x1b[2J text\n";
    const db = databaseOf(place.home);
    db.run("UPDATE page SET name = ?, body = ? WHERE name = 'Home'", [name, body]);
    db.close();
    for (const argv of [
      ["page", "list"],
      ["page", "update", "3", "--body", "-"],
      ["page", "move", "3", "--folder", "guides"],
    ]) {
      const result = await run(argv, place, body);
      expect(result.exitCode).toBe(0);
      expect(result.stdout).toContain("Evil page");
      expect(result.stdout).not.toContain("\x1b");
      expect(result.stdout).not.toContain("\x07");
    }
    const shownText = await run(["page", "show", "GUIDES/evil\x1b]52;c;SGVsbG8=\x07 PAGE"], place);
    expect(shownText.stdout).toBe("Body text\n");
    const json = await run(["page", "show", `guides/${name}`, "--json"], place);
    expect(json.stdout).not.toContain("\x1b");
    expect(json.stdout).toContain("Evil\\u001b]52;c;SGVsbG8=\\u0007 page");
    expect(json.stdout).toContain("Body\\u001b[2J text");
    expect(ok(json)).toMatchObject({ name, body });
    const listed = await run(["page", "list", "--json"], place);
    expect(listed.stdout).toContain("Evil\\u001b]52;c;SGVsbG8=\\u0007 page");
    const deleted = await run(["page", "delete", "3"], place);
    expect(deleted.stdout).toBe("deleted page Evil page\n");
  });
});

type Row = ErrorRow<"none">;

const otherEtag = (etag: string) => (etag === "AAAAAA" ? "BBBBBB" : "AAAAAA");

const ERROR_ROWS: readonly Row[] = [
  ...["0", "0-3", "80-40", "abc", "3-x", ""].map(
    (range): Row => ({
      name: `show: --lines ${JSON.stringify(range)}, before any project opens`,
      argv: () => ["page", "show", "Home", "--lines", range],
      code: "usage",
      flag: "--lines",
      place: "none",
    }),
  ),
  {
    name: "show: --lines starting past the end",
    argv: () => ["page", "show", "Home", "--lines", "2-"],
    code: "validation",
    rule: "line-range",
  },
  {
    name: "show: --lines of a page with no body",
    argv: () => ["page", "show", "1", "--lines", "1"],
    code: "validation",
    rule: "line-range",
  },
  { name: "show: no such page", argv: () => ["page", "show", "Nope"], code: "not-found" },
  { name: "show: no such id", argv: () => ["page", "show", "9"], code: "not-found" },
  {
    name: "show: a nested page without its folder",
    argv: () => ["page", "show", "Install"],
    code: "not-found",
  },
  {
    name: "show: a page in another folder",
    argv: () => ["page", "show", "guides/setup/Install"],
    code: "not-found",
  },
  {
    name: "update: no such page",
    argv: () => ["page", "update", "9", "--body", "x"],
    code: "not-found",
  },
  {
    name: "rename: no such page",
    argv: () => ["page", "rename", "9", "Other"],
    code: "not-found",
  },
  {
    name: "move: no such page",
    argv: () => ["page", "move", "9", "--folder", ""],
    code: "not-found",
  },
  { name: "delete: no such page", argv: () => ["page", "delete", "9"], code: "not-found" },
  ...(["update", "rename", "move", "delete"] as const).flatMap((command): Row[] => {
    const tail = { update: ["--body", "x"], rename: ["Other"], move: ["--folder", ""], delete: [] }[
      command
    ];
    const row = (name: string, id: string, place?: "none"): Row => ({
      name: `${command}: ${name}`,
      argv: () => ["page", command, id, ...tail],
      code: "usage",
      argument: "id",
      ...(place === undefined ? {} : { place }),
    });
    return [
      row("a name", "Home"),
      row("a path", "guides/Install"),
      row("a name with no project", "Home", "none"),
    ];
  }),

  {
    name: "create: a bad name",
    argv: () => ["page", "create", "a|b"],
    code: "validation",
    rule: "page-name",
  },
  {
    name: "rename: a bad new name",
    argv: () => ["page", "rename", "1", "a/b"],
    code: "validation",
    rule: "page-name",
  },
  {
    name: "create: a bad name with no project",
    argv: () => ["page", "create", "a/b"],
    code: "validation",
    rule: "page-name",
    place: "none",
  },
  {
    name: "create: a bad name is refused before stdin is read",
    argv: () => ["page", "create", "a/b", "--body", "-"],
    stdin: new Uint8Array([0xff]),
    code: "validation",
    rule: "page-name",
  },
  {
    name: "rename: a bad new name with no project",
    argv: () => ["page", "rename", "1", "#1"],
    code: "validation",
    rule: "page-name",
    place: "none",
  },
  {
    name: "create: a body that is not UTF-8",
    argv: () => ["page", "create", "New", "--body", "-"],
    stdin: new Uint8Array([0xff, 0xfe, 0x41]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "update: a body that is not UTF-8",
    argv: () => ["page", "update", "1", "--body", "-"],
    stdin: new Uint8Array([0xc3]),
    code: "validation",
    rule: "body-utf8",
  },
  {
    name: "create: --folder that does not exist",
    argv: () => ["page", "create", "New", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "create: --folder no folder could have",
    argv: () => ["page", "create", "New", "--folder", "guides//setup"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "list: --folder that does not exist",
    argv: () => ["page", "list", "--folder", "guides/nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "move: --folder that does not exist",
    argv: () => ["page", "move", "1", "--folder", "nope"],
    code: "validation",
    rule: "unknown-folder",
  },
  {
    name: "update: --if-match of the wrong form",
    argv: () => ["page", "update", "1", "--body", "x", "--if-match", "abc"],
    code: "validation",
    rule: "etag",
  },

  {
    name: "create: a name in use, in another case",
    argv: () => ["page", "create", "INSTALL", "--folder", "guides/setup"],
    code: "name-taken",
  },
  {
    name: "rename: to another page's name",
    argv: () => ["page", "rename", "1", "home"],
    code: "name-taken",
  },

  {
    name: "update: another etag",
    argv: (etag) => ["page", "update", "1", "--body", "x", "--if-match", otherEtag(etag)],
    code: "conflict",
  },
];

describe("a line range", () => {
  const body = "# Install\n\nRun it.\n\n## Linux\n\nUse the script.\n";

  async function withBody(): Promise<Place> {
    const place = await newProject();
    ok(await run(["page", "create", "Install", "--body", "-", "--json"], place, body));
    return place;
  }

  test("JSON holds those lines of the body and says which, of how many", async () => {
    const place = await withBody();
    const whole = await showPage(place, "1");
    const shown = ok(await run(["page", "show", "1", "--lines", "5-7", "--json"], place));
    expect(shown).toEqual({
      ...whole,
      body: "## Linux\n\nUse the script.",
      lines: { from: 5, to: 7, total: 7 },
    });
    expect(ok(await run(["page", "show", "1", "--lines", "3", "--json"], place))).toMatchObject({
      body: "Run it.",
      lines: { from: 3, to: 3, total: 7 },
    });
    expect(ok(await run(["page", "show", "1", "--lines", "6-", "--json"], place))).toMatchObject({
      body: "\nUse the script.",
      lines: { from: 6, to: 7, total: 7 },
    });
    expect(whole).not.toHaveProperty("lines");
  });

  test("text says which lines, then shows them", async () => {
    const place = await withBody();
    expect((await run(["page", "show", "Install", "--lines", "3-5"], place)).stdout).toBe(
      "lines 3-5 of 7\nRun it.\n\n## Linux\n",
    );
    expect((await run(["page", "show", "Install", "--lines", "3-4"], place)).stdout).toBe(
      "lines 3-4 of 7\nRun it.\n\n",
    );
    expect((await run(["page", "show", "Install", "--lines", "4"], place)).stdout).toBe(
      "lines 4-4 of 7\n\n",
    );
  });

  test("a range past the end stops at the last line", async () => {
    const place = await withBody();
    expect(ok(await run(["page", "show", "1", "--lines", "7-400", "--json"], place))).toMatchObject(
      { body: "Use the script.", lines: { from: 7, to: 7, total: 7 } },
    );
  });

  test("a start past the end fails with the body's line count", async () => {
    const place = await withBody();
    const result = await run(["page", "show", "1", "--lines", "8-9", "--json"], place);
    expect(result.exitCode).toBe(1);
    expect(oneDocument(result.stderr)).toMatchObject({
      error: { code: "validation", details: { rule: "line-range", total: 7 } },
    });
  });
});

describe("every error path", () => {
  let project: Place;
  let etag: string;
  let none: Place;
  let before: unknown;

  beforeAll(async () => {
    project = await pages();
    etag = (await showPage(project, "1")).etag;
    before = ok(await run(["page", "list", "--json"], project));
    none = noProject(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === "none" ? none : project, etag);
  });

  test("leave the pages as they were", async () => {
    expect(ok(await run(["page", "list", "--json"], project))).toEqual(before);
    expect((await showPage(project, "Home")).body).toBe("Welcome\n");
  });
});
