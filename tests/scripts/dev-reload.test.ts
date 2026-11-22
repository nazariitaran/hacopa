import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { newProject, ok, type Place, run } from "../cli/project-calls.ts";
import { freshHome, listTree, workFolder } from "../workspace.ts";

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

async function listings(home: string): Promise<string[]> {
  const place = { home, cwd: workFolder() };
  const out: string[] = [];
  for (const argv of [
    ["ticket", "list"],
    ["status", "list"],
    ["settings", "list"],
  ]) {
    const result = await run([...argv, "--json", "--project", "demo"], place);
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
});
