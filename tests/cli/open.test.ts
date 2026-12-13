import { beforeAll, describe, expect, test } from "bun:test";
import { type ErrorRow, expectErrorRow, newProject, ok, type Place, run } from "./project-calls.ts";

async function filled(): Promise<Place> {
  const place = await newProject();
  for (const argv of [
    ["ticket", "create", "--title", "Parse flags"],
    ["ticket", "create", "--title", "Write help"],
    ["ticket", "create", "--title", "write HELP"],
    ["ticket", "create", "--title", "2026"],
    ["page", "create", "Install Guide"],
    ["page-folder", "create", "guides/setup"],
    ["page", "create", "Nested", "--folder", "guides/setup"],
    ["milestone", "create", "Beta"],
    ["plan", "create", "Rollout"],
  ]) {
    ok(await run(["--json", ...argv], place));
  }
  return place;
}

describe("the open commands without a terminal", () => {
  let place: Place;
  beforeAll(async () => {
    place = await filled();
  });

  const openJson = (lines: string[][]) =>
    Promise.all(lines.map(async (argv) => ok(await run([...argv, "--json"], place))));

  test("check the thing exists by id or name and say how to open it", async () => {
    const lines = [
      ["ticket", "open", "1"],
      ["page", "open", "install guide"],
      ["plan", "open", "ROLLOUT"],
      ["milestone", "open", "Beta"],
    ];
    expect(await openJson(lines)).toEqual([
      { kind: "ticket", id: 1, name: "Parse flags" },
      { kind: "page", id: 1, name: "Install Guide" },
      { kind: "plan", id: 1, name: "Rollout" },
      { kind: "milestone", id: 1, name: "Beta" },
    ]);
    const text = await Promise.all(lines.map(async (argv) => (await run(argv, place)).stdout));
    expect(text).toEqual([
      "run it in a terminal to open ticket #1 in the TUI\n",
      'run it in a terminal to open page "Install Guide" in the TUI\n',
      'run it in a terminal to open plan "Rollout" in the TUI\n',
      'run it in a terminal to open milestone "Beta" in the TUI\n',
    ]);
  });

  test("digits are an id for every kind, and a title or a page path is a name", async () => {
    expect(
      await openJson([
        ["ticket", "open", "parse FLAGS"],
        ["page", "open", "2"],
        ["page", "open", "Guides/Setup/nested"],
        ["plan", "open", "1"],
        ["milestone", "open", "1"],
      ]),
    ).toEqual([
      { kind: "ticket", id: 1, name: "Parse flags" },
      { kind: "page", id: 2, name: "guides/setup/Nested" },
      { kind: "page", id: 2, name: "guides/setup/Nested" },
      { kind: "plan", id: 1, name: "Rollout" },
      { kind: "milestone", id: 1, name: "Beta" },
    ]);
  });

  test("a name of digits only is written with its double quotes kept", async () => {
    expect(await openJson([["ticket", "open", '"2026"']])).toEqual([
      { kind: "ticket", id: 4, name: "2026" },
    ]);
  });
});

const ERROR_ROWS: readonly ErrorRow[] = [
  { name: "ticket: no such id", argv: () => ["ticket", "open", "9"], code: "not-found" },
  { name: "ticket: no such title", argv: () => ["ticket", "open", "Nope"], code: "not-found" },
  {
    name: "ticket: a title two tickets have",
    argv: () => ["ticket", "open", "write help"],
    code: "validation",
    rule: "ambiguous-title",
  },
  { name: "page: no such id", argv: () => ["page", "open", "9"], code: "not-found" },
  { name: "page: no such page", argv: () => ["page", "open", "Nope"], code: "not-found" },
  {
    name: "page: a nested page without its folder",
    argv: () => ["page", "open", "Nested"],
    code: "not-found",
  },
  { name: "plan: no such id", argv: () => ["plan", "open", "9"], code: "not-found" },
  { name: "plan: no such plan", argv: () => ["plan", "open", "Nope"], code: "not-found" },
  { name: "milestone: no such id", argv: () => ["milestone", "open", "9"], code: "not-found" },
  {
    name: "milestone: no such milestone",
    argv: () => ["milestone", "open", "Nope"],
    code: "not-found",
  },
];

describe("every error path", () => {
  let project: Place;
  beforeAll(async () => {
    project = await filled();
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, project);
  });

  test("the refusals name the way to the thing, and never a ticket's title", async () => {
    const message = async (argv: string[]) => (await run(argv, project)).stderr;
    expect(await message(["page", "open", "Nested"])).toContain(
      'no page is at "Nested"; a page of that name is at "guides/setup/Nested"',
    );
    expect(await message(["ticket", "open", "write help"])).toContain(
      "2 tickets have that title, #2, #3; open one by its id",
    );
    expect(await message(["ticket", "open", "Nope"])).not.toContain("Nope");
  });
});
