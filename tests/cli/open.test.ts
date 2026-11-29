import { beforeAll, describe, expect, test } from "bun:test";
import {
  type ErrorRow,
  expectErrorRow,
  newerSchemaProject,
  newProject,
  noProject,
  ok,
  type Place,
  run,
} from "./project-calls.ts";

async function filled(): Promise<Place> {
  const place = await newProject();
  for (const argv of [
    ["ticket", "create", "--title", "Parse flags"],
    ["page", "create", "Install Guide"],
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

  test("check the thing exists and say how to open it", async () => {
    const lines = [
      ["ticket", "open", "1"],
      ["page", "open", "install guide"],
      ["plan", "open", "ROLLOUT"],
      ["milestone", "open", "Beta"],
    ];
    const json = await Promise.all(
      lines.map(async (argv) => ok(await run([...argv, "--json"], place))),
    );
    expect(json).toEqual([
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
});

type Row = ErrorRow<"none" | "newer-schema">;

const ERROR_ROWS: readonly Row[] = [
  { name: "ticket: no such ticket", argv: () => ["ticket", "open", "9"], code: "not-found" },
  {
    name: "ticket: a malformed id",
    argv: () => ["ticket", "open", "x"],
    code: "usage",
    argument: "id",
  },
  { name: "ticket: no id", argv: () => ["ticket", "open"], code: "usage" },
  { name: "page: no such page", argv: () => ["page", "open", "Nope"], code: "not-found" },
  { name: "plan: no such plan", argv: () => ["plan", "open", "Nope"], code: "not-found" },
  {
    name: "milestone: no such milestone",
    argv: () => ["milestone", "open", "Nope"],
    code: "not-found",
  },
  {
    name: "no project",
    argv: () => ["ticket", "open", "1"],
    code: "no-project",
    place: "none",
  },
  {
    name: "database stamped by a newer hacopa",
    argv: () => ["page", "open", "Install Guide"],
    code: "schema-version",
    place: "newer-schema",
  },
];

describe("every error path", () => {
  let project: Place;
  let places: Record<NonNullable<Row["place"]>, Place>;
  beforeAll(async () => {
    project = await filled();
    places = { none: noProject(project), "newer-schema": await newerSchemaProject() };
  });

  test.each(ERROR_ROWS.map((row) => [row.name, row] as const))("%s", async (_, row) => {
    await expectErrorRow(row, row.place === undefined ? project : places[row.place]);
  });
});
