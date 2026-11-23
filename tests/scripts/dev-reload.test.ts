import { describe, expect, test } from "bun:test";
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { databaseOf, newProject, ok, type Place, run } from "../cli/project-calls.ts";
import { freshHome, listTree, projectFolders, registryOf, workFolder } from "../workspace.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/dev-reload.ts");

function reload(args: readonly string[], home: string, cwd: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, ...args], {
    cwd,
    env: { ...process.env, HACOPA_HOME: home },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

async function build(place: Place): Promise<void> {
  const calls: [string[], string?][] = [
    [["settings", "set", "startupPage", "docs"]],
    [["status", "rename", "To do", "Todo"]],
    [["status", "add", "Won't do", "--category", "complete"]],
    [["status", "add", "Review", "--category", "started"]],
    [["status", "move", "Review", "--before", "In progress"]],
    [["status", "add", "Blocked", "--category", "started"]],
    [["status", "remove", "Blocked"]],
    [["status", "default", "Review"]],
    [
      ["ticket", "create", "--title", "Parse flags", "--description", "-", "--tag", "cli"],
      "Two\nlines",
    ],
    [
      [
        "ticket",
        "create",
        "--title",
        "Write help",
        "--assignee",
        "ada",
        "--tag",
        "Docs",
        "--tag",
        "cli",
      ],
    ],
    [["ticket", "create", "--title", "Release", "--depends-on", "1,2"]],
    [["ticket", "create", "--title", "Dropped", "--tag", "gone"]],
    [["ticket", "delete", "4"]],
    [["ticket", "move", "3", "--top"]],
    [["ticket", "update", "1", "--status", "Done"]],
  ];
  for (const [argv, stdin] of calls) ok(await run([...argv, "--json"], place, stdin));
}

async function listings(home: string, project = "demo"): Promise<string[]> {
  const place = { home, cwd: workFolder() };
  const out: string[] = [];
  for (const argv of [
    ["ticket", "list"],
    ["status", "list"],
    ["tag", "list"],
    ["settings", "list"],
  ]) {
    const result = await run([...argv, "--json", "--project", project], place);
    ok(result);
    out.push(result.stdout);
  }
  return out;
}

describe("dev-reload", () => {
  test("a dump loaded into another data folder lists the same tickets and statuses", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    const cwd = workFolder();

    const dumped = reload(["dump", file, "--project", "demo"], source.home, cwd);
    expect(dumped).toMatchObject({ exitCode: 0, stderr: "" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const data = await Bun.file(file).json();
    expect(data.version).toBe(1);
    expect(data.sequences).toEqual({ status: 7, ticket: 4, tag: 3 });

    const target = freshHome();
    const loaded = reload(["load", file], target, cwd);
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(listTree(cwd)).toEqual([]);

    const before = await listings(source.home);
    expect(await listings(target)).toEqual(before);
    expect(before[0]).toContain('"Write help"');

    // The removed ids stay used: the next status and ticket get the same ids in both.
    for (const home of [source.home, target]) {
      const place = { home, cwd };
      ok(
        await run(
          ["status", "add", "Later", "--category", "unstarted", "--json", "--project", "demo"],
          place,
        ),
      );
      ok(await run(["ticket", "create", "--title", "New", "--json", "--project", "demo"], place));
    }
    const statuses = (home: string) =>
      run(["status", "list", "--json", "--project", "demo"], { home, cwd });
    expect((await statuses(target)).stdout).toBe((await statuses(source.home)).stdout);
    const created = await run(["ticket", "show", "5", "--json", "--project", "demo"], {
      home: target,
      cwd,
    });
    expect(ok(created)).toMatchObject({ id: 5, title: "New", status: "Review" });
  });

  test("load refuses a project name the data folder has", async () => {
    const source = await newProject();
    const file = join(workFolder(), "demo.json");
    const cwd = workFolder();
    expect(reload(["dump", file], source.home, source.cwd).exitCode).toBe(0);
    const refused = reload(["load", file], source.home, cwd);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('a project named "demo" exists');
    const renamed = reload(["load", file, "--name", "copy"], source.home, cwd);
    expect(renamed.exitCode).toBe(1);
    expect(renamed.stderr).toContain("already holds project");
  });

  test("load refuses a dump of another format version", async () => {
    const file = join(workFolder(), "old.json");
    await Bun.write(file, JSON.stringify({ version: 0 }));
    const refused = reload(["load", file], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("its version is 0; this script reads 1");
  });

  test("load --name gives the loaded project another name", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    expect(reload(["dump", file], source.home, source.cwd).exitCode).toBe(0);
    const target = freshHome();
    expect(reload(["load", file, "--name", "copy"], target, workFolder())).toMatchObject({
      exitCode: 0,
      stderr: "",
    });
    expect(registryOf(target).projects.map(({ name, folders }) => ({ name, folders }))).toEqual([
      { name: "copy", folders: [] },
    ]);
    const settings = ok(
      await run(["settings", "list", "--json", "--project", "copy"], { home: target, cwd: "/" }),
    );
    expect(settings).toContainEqual({
      scope: "project",
      key: "name",
      value: "copy",
      isDefault: false,
    });
    const [tickets, statuses, tags] = await listings(target, "copy");
    expect([tickets, statuses, tags]).toEqual((await listings(source.home)).slice(0, 3));
  });

  describe("load refuses a broken dump and leaves nothing behind", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    expect(reload(["dump", file], source.home, source.cwd).exitCode).toBe(0);
    const good = await Bun.file(file).json();

    type Change = (dump: typeof good) => void;
    const cases: [string, Change, string][] = [
      [
        "a second fixed status",
        (d) => (d.statuses[1].isFixed = true),
        "it needs exactly one fixed status, in the backlog category",
      ],
      [
        "no starting status",
        (d) => {
          for (const status of d.statuses) status.isStarting = false;
        },
        "it needs exactly one starting status",
      ],
      [
        "a ticket id of 0",
        (d) => (d.tickets[0].id = 0),
        "tickets[0].id is missing or has the wrong type",
      ],
      [
        "a malformed rank",
        (d) => (d.tickets[0].rank = "!"),
        "ticket 1 has a rank that is not a valid key",
      ],
      ["a malformed etag", (d) => (d.tickets[0].etag = "x"), "ticket 1 has a malformed etag"],
      [
        "a cycle",
        (d) => (d.tickets[0].dependsOn = [3]),
        "ticket 1 cannot depend on ticket 3: it would make the cycle 1 -> 3 -> 1",
      ],
      [
        "a self-dependency",
        (d) => (d.tickets[1].dependsOn = [2]),
        "ticket 2 cannot depend on itself",
      ],
      [
        "two tickets with one rank",
        (d) => (d.tickets[1].rank = d.tickets[0].rank),
        "its rows do not fit the database: UNIQUE constraint failed: ticket.rank",
      ],
    ];
    for (const [name, change, message] of cases) {
      test(name, async () => {
        const broken = structuredClone(good);
        change(broken);
        const path = join(workFolder(), "broken.json");
        await Bun.write(path, JSON.stringify(broken));
        const home = freshHome();
        const refused = reload(["load", path], home, workFolder());
        expect(refused.exitCode).toBe(1);
        expect(refused.stderr).toBe(`dev-reload: the dump file is not valid: ${message}\n`);
        expect(projectFolders(home)).toEqual([]);
        expect(registryOf(home).projects).toEqual([]);
      });
    }
  });

  test("load reports a file it cannot read", () => {
    const folder = workFolder();
    const refused = reload(["load", folder], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toBe(`dev-reload: ${folder} could not be read: EISDIR\n`);
  });

  test("dump refuses a project with no database or no name row, and writes no file", async () => {
    const file = join(workFolder(), "demo.json");

    const unnamed = await newProject();
    const db = databaseOf(unnamed.home);
    db.run("DELETE FROM setting WHERE key = 'project-name'");
    db.close();
    const noName = reload(["dump", file], unnamed.home, unnamed.cwd);
    expect(noName.exitCode).toBe(1);
    expect(noName.stderr).toContain("the project database has no project-name setting");

    const missing = await newProject();
    const [project] = registryOf(missing.home).projects;
    rmSync(projectDatabasePath(project?.id ?? "", { HACOPA_HOME: missing.home }));
    const noDatabase = reload(["dump", file], missing.home, missing.cwd);
    expect(noDatabase.exitCode).toBe(1);
    expect(noDatabase.stderr).toContain('project "demo" has no database at');

    expect(await Bun.file(file).exists()).toBe(false);
  });
});
