import { beforeAll, describe, expect, test } from "bun:test";
import {
  type ErrorRow,
  expectErrorRow,
  newProject,
  ok,
  type Place,
  run,
  stableText,
} from "./project-calls.ts";

interface Named {
  readonly name?: string;
  readonly path?: string;
  readonly archived: boolean;
}

/**
 * Folders 1 old, 2 old/inner, 3 live; pages 1 Retired in old/inner, 2 Note in old, 3 Current in
 * live linking to Retired, 4 Top at the top level; a thread on Retired and on Current.
 */
async function docs(): Promise<Place> {
  const place = await newProject();
  for (const path of ["old/inner", "live"]) {
    ok(await run(["page-folder", "create", path, "--json"], place));
  }
  const pages: [string, string, string][] = [
    ["Retired", "old/inner", "Hello"],
    ["Note", "old", "Hi"],
    ["Current", "live", "Hello, see [[old/inner/Retired]]"],
    ["Top", "", "Hi"],
  ];
  for (const [name, folder, body] of pages) {
    ok(await run(["page", "create", name, "--folder", folder, "--body", body, "--json"], place));
  }
  for (const page of ["old/inner/Retired", "live/Current"]) {
    ok(
      await run(
        ["page-comment", "create", page, "--quote", "Hello", "--body", "Check", "--json"],
        place,
      ),
    );
  }
  return place;
}

async function names(place: Place, ...argv: string[]): Promise<[string, boolean][]> {
  return (ok(await run([...argv, "--json"], place)) as Named[]).map((row) => [
    row.path ?? row.name ?? "",
    row.archived,
  ]);
}

describe("archiving through the CLI", () => {
  test("page-folder archive takes everything below along, and page-folder unarchive gives it back", async () => {
    const place = await docs();
    const page = ok(await run(["page", "show", "1", "--json"], place)) as { etag: string };
    expect(ok(await run(["page-folder", "archive", "1", "--json"], place))).toEqual({
      folder: { id: 1, name: "old", path: "old", pages: 1, archived: true },
      folders: ["old/inner"],
      pages: ["Retired", "Note"],
    });
    expect(await names(place, "page-folder", "list")).toEqual([["live", false]]);
    expect(await names(place, "page-folder", "list", "--include-archived")).toEqual([
      ["live", false],
      ["old", true],
      ["old/inner", true],
    ]);
    expect(await names(place, "page", "list")).toEqual([
      ["Current", false],
      ["Top", false],
    ]);
    expect(await names(place, "page", "list", "--include-archived")).toEqual([
      ["Current", false],
      ["Retired", true],
      ["Note", true],
      ["Top", false],
    ]);
    expect(await names(place, "page", "list", "--folder", "old", "--include-archived")).toEqual([
      ["Retired", true],
      ["Note", true],
    ]);
    const shown = ok(await run(["page", "show", "old/inner/Retired", "--json"], place));
    expect(shown).toMatchObject({ id: 1, archived: true, etag: page.etag });

    ok(await run(["page-folder", "unarchive", "1", "--json"], place));
    expect(await names(place, "page", "list")).toHaveLength(4);
  });

  test("page archive and unarchive write the flag alone", async () => {
    const place = await docs();
    const { openThreads, ...before } = ok(await run(["page", "show", "4", "--json"], place)) as {
      openThreads: number;
    };
    expect(openThreads).toBe(0);
    expect(ok(await run(["page", "archive", "4", "--json"], place))).toEqual({
      ...before,
      archived: true,
    });
    expect(ok(await run(["page", "unarchive", "4", "--json"], place))).toEqual(before);
  });

  test("page unarchive takes a page out of an archived folder to the top level", async () => {
    const place = await docs();
    ok(await run(["page-folder", "archive", "1", "--json"], place));
    expect(ok(await run(["page", "unarchive", "1", "--json"], place))).toMatchObject({
      name: "Retired",
      folder: null,
      archived: false,
    });
    expect(await names(place, "page-folder", "list", "--include-archived")).toEqual([
      ["live", false],
      ["old", true],
      ["old/inner", true],
    ]);
  });

  test("text output", async () => {
    const place = await docs();
    const text = async (...argv: string[]) => {
      const result = await run(argv, place);
      expect([result.exitCode, result.stderr]).toEqual([0, ""]);
      return stableText(result.stdout);
    };
    expect(await text("page-folder", "archive", "2")).toBe(
      "archived folder old/inner\nno folder went with it\n1 page went with it: Retired\n",
    );
    expect(await text("page", "archive", "4")).toBe("archived page Top\n");
    expect(await text("page-folder", "list", "--include-archived")).toBe(
      "3  live       1 page\n1  old        1 page\n2  old/inner  1 page  archived\n",
    );
    expect(await text("page", "list", "--include-archived")).toBe(
      [
        "3  live       Current  <time>",
        "1  old/inner  Retired  <time>  archived",
        "2  old        Note     <time>",
        "4  -          Top      <time>  archived",
        "",
      ].join("\n"),
    );
    expect(await text("page", "unarchive", "4")).toBe("unarchived page Top\n");
    expect(await text("page-folder", "unarchive", "2")).toBe(
      "unarchived folder old/inner\nno folder went with it\n1 page went with it: Retired\n",
    );
  });

  test("page check skips archived pages unless asked, and a link to one resolves", async () => {
    const place = await docs();
    ok(await run(["page", "update", "2", "--body", "[[Nowhere]]", "--json"], place));
    ok(await run(["page-folder", "archive", "1", "--json"], place));
    expect(ok(await run(["page", "check", "--json"], place))).toEqual({ pages: 2, problems: [] });
    const all = await run(["page", "check", "--include-archived", "--json"], place);
    expect(all.exitCode).toBe(1);
    expect(all.stderr).toContain('"page":"Note"');
    expect(ok(await run(["page", "check", "3", "--json"], place))).toEqual({
      pages: 1,
      problems: [],
    });
  });

  test("page-comment list leaves the threads of archived pages out unless asked", async () => {
    const place = await docs();
    ok(await run(["page", "archive", "1", "--json"], place));
    const pages = async (...argv: string[]) =>
      (
        ok(await run(["page-comment", "list", "--json", ...argv], place)) as { pageName: string }[]
      ).map((thread) => thread.pageName);
    expect(await pages()).toEqual(["Current"]);
    expect(await pages("--include-archived")).toEqual(["Current", "Retired"]);
    expect(await pages("--page", "old/inner/Retired")).toEqual(["Retired"]);
    expect(ok(await run(["page-comment", "show", "1", "--json"], place))).toMatchObject({
      pageName: "Retired",
    });
  });
});

const ERROR_ROWS: ErrorRow[] = [
  {
    name: "page update on an archived page",
    argv: () => ["page", "update", "1", "--body", "x"],
    code: "archived",
  },
  {
    name: "page rename on an archived page",
    argv: () => ["page", "rename", "1", "Other"],
    code: "archived",
  },
  {
    name: "page move of an archived page",
    argv: () => ["page", "move", "1", "--folder", ""],
    code: "archived",
  },
  {
    name: "page move into an archived folder",
    argv: () => ["page", "move", "4", "--folder", "old"],
    code: "archived",
  },
  {
    name: "page create in an archived folder",
    argv: () => ["page", "create", "New", "--folder", "old"],
    code: "archived",
  },
  {
    name: "page-folder create in an archived folder",
    argv: () => ["page-folder", "create", "old/new"],
    code: "archived",
  },
  {
    name: "page-folder rename of an archived folder",
    argv: () => ["page-folder", "rename", "1", "older"],
    code: "archived",
  },
  {
    name: "page-folder move of an archived folder",
    argv: () => ["page-folder", "move", "2", "--folder", ""],
    code: "archived",
  },
  {
    name: "page-folder move into an archived folder",
    argv: () => ["page-folder", "move", "3", "--folder", "old"],
    code: "archived",
  },
  {
    name: "page-folder unarchive in an archived folder",
    argv: () => ["page-folder", "unarchive", "2"],
    code: "archived",
  },
  {
    name: "page-comment create on an archived page",
    argv: () => ["page-comment", "create", "old/inner/Retired", "--quote", "Hello", "--body", "x"],
    code: "archived",
  },
  {
    name: "page-comment reply on an archived page",
    argv: () => ["page-comment", "reply", "1", "--body", "x"],
    code: "archived",
  },
  {
    name: "page-comment resolve on an archived page",
    argv: () => ["page-comment", "resolve", "1"],
    code: "archived",
  },
  {
    name: "page-comment delete on an archived page",
    argv: () => ["page-comment", "delete", "1"],
    code: "archived",
  },
  {
    name: "page create with an archived page's name",
    argv: () => ["page", "create", "retired"],
    code: "name-taken",
  },
  {
    name: "page archive with no such page",
    argv: () => ["page", "archive", "99"],
    code: "not-found",
  },
  {
    name: "page-folder archive with no such folder",
    argv: () => ["page-folder", "archive", "99"],
    code: "not-found",
  },
  { name: "page archive with a path", argv: () => ["page", "archive", "Top"], code: "usage" },
];

describe("every archive error path", () => {
  let project: Place;
  let before: { folders: unknown; pages: unknown; threads: unknown };

  const state = async (place: Place) => ({
    folders: ok(await run(["page-folder", "list", "--include-archived", "--json"], place)),
    pages: ok(await run(["page", "list", "--include-archived", "--json"], place)),
    threads: ok(
      await run(["page-comment", "list", "--status", "all", "--include-archived", "--json"], place),
    ),
  });

  beforeAll(async () => {
    project = await docs();
    ok(await run(["page-folder", "archive", "1", "--json"], project));
    before = await state(project);
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, project);
  });

  test("leave the folders, pages and threads as they were", async () => {
    expect(await state(project)).toEqual(before);
  });

  test("deleting an archived page and folder works", async () => {
    const place = await docs();
    ok(await run(["page-folder", "archive", "1", "--json"], place));
    ok(await run(["page", "delete", "1", "--json"], place));
    expect(ok(await run(["page-folder", "delete", "1", "--json"], place))).toMatchObject({
      pages: ["Note"],
    });
  });
});
