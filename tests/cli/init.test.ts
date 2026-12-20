import { describe, expect, test } from "bun:test";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { readLog } from "../../src/log/read.ts";
import { logFolder } from "../../src/service/paths.ts";
import { addFolder } from "../../src/store/registry.ts";
import {
  freshHome,
  projectFolders,
  registryOf,
  repoWithWorktree,
  workFolder,
} from "../workspace.ts";
import { ALL_COMMANDS, run as runWith } from "./harness.ts";

const commands = ALL_COMMANDS;
const CRASH_ENTRY = join(import.meta.dir, "crash-entry.ts");

function run(argv: readonly string[], options: { home: string; cwd?: string }) {
  return runWith(argv, { ...options, commands });
}

/** The folder's own name, every character outside `[A-Za-z0-9-]` made a `-`. */
function nameOf(path: string): string {
  return (path.split("/").findLast((part) => part !== "") ?? "").replace(/[^A-Za-z0-9-]/g, "-");
}

function errorOf(result: { stderr: string }) {
  return JSON.parse(result.stderr).error as { code: string; message: string; details: unknown };
}

async function init(home: string, cwd: string, ...flags: string[]) {
  return run(["init", "--json", ...flags], { home, cwd });
}

async function where(home: string, cwd: string, ...flags: string[]) {
  return run(["where", "--json", ...flags], { home, cwd });
}

describe("hacopa init", () => {
  test("registers the resolved folder, creates projects/<id>/project.db and names it by the folder", async () => {
    const home = freshHome();
    const real = workFolder("real", "My Proj");
    const link = join(dirname(dirname(real)), "link");
    symlinkSync(dirname(real), link);
    const result = await init(home, join(link, "My Proj"));
    expect(result.exitCode).toBe(0);
    const project = JSON.parse(result.stdout);
    const resolved = realpathSync(real);
    expect(project.name).toBe("My-Proj");
    expect(registryOf(home).projects).toEqual([
      { id: project.id, name: project.name, folders: [resolved] },
    ]);
    expect(existsSync(join(home, "projects", project.id, "project.db"))).toBe(true);
    const found = await where(home, real);
    expect(found.exitCode).toBe(0);
    expect(JSON.parse(found.stdout)).toEqual({
      id: project.id,
      name: project.name,
      record: { id: project.id, name: project.name },
    });
  });

  test("in /tmp/x-<random>/My Proj the name is the folder's, whatever /tmp resolves to", async () => {
    const home = freshHome();
    const parent = mkdtempSync("/tmp/x-");
    try {
      const folder = join(parent, "My Proj");
      mkdirSync(folder);
      const result = await init(home, folder);
      expect(result.exitCode).toBe(0);
      const { name } = JSON.parse(result.stdout);
      expect(name).toBe("My-Proj");
    } finally {
      rmSync(parent, { recursive: true, force: true });
    }
  });

  test("--name names the project", async () => {
    const home = freshHome();
    const result = await init(home, workFolder(), "--name", "demo");
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout).name).toBe("demo");
    expect(registryOf(home).projects.map((p) => p.name)).toEqual(["demo"]);
  });

  test("prints the project in plain text without --json", async () => {
    const home = freshHome();
    const folder = realpathSync(workFolder());
    const result = await run(["init", "--name", "demo"], { home, cwd: folder });
    const [project] = registryOf(home).projects;
    expect(result.stdout).toBe(
      `created project "demo" (${project?.id}) for ${folder}\n` +
        "let your coding agents use hacopa: hacopa skill install\n",
    );
  });

  test("leaves the skill's hint out once the user answered whether to install it", async () => {
    const home = freshHome();
    writeFileSync(join(home, "settings.json"), '{"agentSkills":[]}');
    const folder = realpathSync(workFolder());
    const result = await run(["init", "--name", "demo"], { home, cwd: folder });
    const [project] = registryOf(home).projects;
    expect(result.stdout).toBe(`created project "demo" (${project?.id}) for ${folder}\n`);
  });

  test("a second folder whose name gives the same name fails with name-taken and suggests --name", async () => {
    const home = freshHome();
    const base = workFolder();
    mkdirSync(join(base, "one", "a-b"), { recursive: true });
    expect((await init(home, join(base, "one", "a-b"))).exitCode).toBe(0);
    mkdirSync(join(base, "two", "a b"), { recursive: true });
    const second = await init(home, join(base, "two", "a b"));
    expect(second.exitCode).toBe(1);
    expect(second.stdout).toBe("");
    const error = errorOf(second);
    expect(error.code).toBe("name-taken");
    expect(error.message).toContain("--name");
    expect(projectFolders(home)).toHaveLength(1);
    expect((await init(home, join(base, "two", "a b"), "--name", "other")).exitCode).toBe(0);
  });

  test("names are unique ignoring case", async () => {
    const home = freshHome();
    expect((await init(home, workFolder(), "--name", "demo")).exitCode).toBe(0);
    const second = await init(home, workFolder(), "--name", "DEMO");
    expect(errorOf(second).code).toBe("name-taken");
  });

  test("a second init in a folder with a project fails with project-exists and changes nothing", async () => {
    const home = freshHome();
    const folder = workFolder();
    expect((await init(home, folder)).exitCode).toBe(0);
    const before = readFileSync(join(home, "registry.json"), "utf8");
    const folders = projectFolders(home);
    for (const flags of [[], ["--name", "other"]]) {
      const again = await init(home, folder, ...flags);
      expect(again.exitCode).toBe(1);
      expect(again.stdout).toBe("");
      expect(errorOf(again).code).toBe("project-exists");
    }
    expect(readFileSync(join(home, "registry.json"), "utf8")).toBe(before);
    expect(projectFolders(home)).toEqual(folders);
  });

  test("an empty --name is refused", async () => {
    const home = freshHome();
    const result = await init(home, workFolder(), "--name", "");
    expect(errorOf(result).code).toBe("validation");
    expect(projectFolders(home)).toEqual([]);
  });

  test("--project, and --name with --link, are usage errors", async () => {
    const home = freshHome();
    const folder = workFolder();
    expect((await init(home, folder, "--project", "demo")).exitCode).toBe(2);
    expect((await init(home, folder, "--name", "a", "--link", "b")).exitCode).toBe(2);
    expect(projectFolders(home)).toEqual([]);
  });

  test("a crash between the database and the registry write leaves a folder nothing opens", async () => {
    const home = freshHome();
    const folder = workFolder();
    const first = JSON.parse((await init(home, workFolder(), "--name", "first")).stdout);
    const registry = readFileSync(join(home, "registry.json"), "utf8");
    const crashed = Bun.spawn([process.execPath, CRASH_ENTRY, "init"], {
      cwd: folder,
      env: { ...process.env, HACOPA_HOME: home },
      stdout: "ignore",
      stderr: "ignore",
    });
    await crashed.exited;
    expect(crashed.signalCode).toBe("SIGKILL");
    const [leftover] = projectFolders(home).filter((id) => id !== first.id);
    expect(leftover).toBeDefined();
    expect(existsSync(join(home, "projects", `${leftover}`, "project.db"))).toBe(true);
    expect(readFileSync(join(home, "registry.json"), "utf8")).toBe(registry);
    expect(errorOf(await where(home, folder)).code).toBe("no-project");
    const byName = await where(home, folder, "--project", nameOf(realpathSync(folder)));
    expect(errorOf(byName).code).toBe("not-found");
    const created = await init(home, folder);
    expect(created.exitCode).toBe(0);
    const { id } = JSON.parse(created.stdout);
    expect(id).not.toBe(leftover);
    expect(JSON.parse((await where(home, folder)).stdout).id).toBe(id);
  });
});

describe("a command that needs a project", () => {
  test("in a folder with none fails with no-project, naming hacopa init and every project", async () => {
    const home = freshHome();
    const empty = workFolder();
    const none = await run(["where"], { home, cwd: empty });
    expect(none.exitCode).toBe(1);
    expect(none.stderr).toContain("hacopa init");
    expect(none.stderr).toContain("there are no projects");
    await init(home, workFolder(), "--name", "alpha");
    await init(home, workFolder(), "--name", "beta");
    const plain = await run(["where"], { home, cwd: empty });
    expect(plain.exitCode).toBe(1);
    expect(plain.stdout).toBe("");
    expect(plain.stderr).toStartWith("hacopa: no project opens ");
    expect(plain.stderr).toContain('run "hacopa init"');
    expect(plain.stderr).toContain("alpha, beta");
    const json = await where(home, empty);
    expect(json.exitCode).toBe(1);
    expect(json.stdout).toBe("");
    const error = errorOf(json);
    expect(error.code).toBe("no-project");
    expect(error.message).toContain("hacopa init");
    expect(error.details).toEqual({ projects: ["alpha", "beta"] });
  });

  test("in a working directory that does not exist fails with no-project", async () => {
    const home = freshHome();
    expect(errorOf(await where(home, "/no/such/folder")).code).toBe("no-project");
  });

  test("in a subfolder of a registered folder fails with no-project, and works with --project", async () => {
    const home = freshHome();
    const folder = workFolder();
    const sub = join(folder, "sub");
    mkdirSync(sub);
    const { id } = JSON.parse((await init(home, folder, "--name", "demo")).stdout);
    expect(errorOf(await where(home, sub)).code).toBe("no-project");
    const named = await where(home, sub, "--project", "demo");
    expect(named.exitCode).toBe(0);
    expect(JSON.parse(named.stdout).id).toBe(id);
  });

  test("--project works from any folder, ignoring case", async () => {
    const home = freshHome();
    const { id } = JSON.parse((await init(home, workFolder(), "--name", "demo")).stdout);
    for (const cwd of [workFolder(), "/no/such/folder"]) {
      const result = await where(home, cwd, "--project", "Demo");
      expect(result.exitCode).toBe(0);
      expect(JSON.parse(result.stdout)).toMatchObject({ id, name: "demo" });
    }
  });

  test("--project wins over the working directory", async () => {
    const home = freshHome();
    const folder = workFolder();
    await init(home, folder, "--name", "here");
    const { id } = JSON.parse((await init(home, workFolder(), "--name", "there")).stdout);
    expect(JSON.parse((await where(home, folder, "--project", "there")).stdout).id).toBe(id);
  });

  test("an unknown --project fails with not-found and lists the names", async () => {
    const home = freshHome();
    await init(home, workFolder(), "--name", "alpha");
    await init(home, workFolder(), "--name", "beta");
    const result = await where(home, workFolder(), "--project", "gamma");
    expect(result.exitCode).toBe(1);
    const error = errorOf(result);
    expect(error.code).toBe("not-found");
    expect(error.details).toEqual({ name: "gamma", projects: ["alpha", "beta"] });
  });

  test("logs the project's id on the call line", async () => {
    const home = freshHome();
    const folder = workFolder();
    const { id } = JSON.parse((await init(home, folder)).stdout);
    await where(home, folder);
    const calls = readLog(logFolder({ HACOPA_HOME: home }), { level: "info" });
    expect(calls.map((line) => [line.command, line.project])).toEqual([
      ["init", id],
      ["where", id],
    ]);
  });
});

describe("hacopa init --link", () => {
  test("makes an unrelated folder open the project", async () => {
    const home = freshHome();
    const first = workFolder();
    const other = workFolder();
    const { id } = JSON.parse((await init(home, first, "--name", "demo")).stdout);
    const linked = await init(home, other, "--link", "DEMO");
    expect(linked.exitCode).toBe(0);
    expect(JSON.parse(linked.stdout)).toEqual({
      id,
      name: "demo",
      folders: [realpathSync(first), realpathSync(other)],
    });
    expect(JSON.parse((await where(home, other)).stdout).id).toBe(id);
    expect(projectFolders(home)).toEqual([id]);
  });

  test("an unknown project fails with not-found, and a folder that has one with project-exists", async () => {
    const home = freshHome();
    const folder = workFolder();
    await init(home, folder, "--name", "demo");
    expect(errorOf(await init(home, workFolder(), "--link", "nope")).code).toBe("not-found");
    expect(errorOf(await init(home, folder, "--link", "demo")).code).toBe("project-exists");
  });
});

describe("git worktrees", () => {
  test("the worktree's root finds the main checkout's project; its subfolder does not", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    const { id } = JSON.parse((await init(home, main)).stdout);
    const found = await where(home, wt);
    expect(found.exitCode).toBe(0);
    expect(JSON.parse(found.stdout).id).toBe(id);
    expect(projectFolders(home)).toEqual([id]);
    const sub = join(wt, "sub");
    mkdirSync(sub);
    expect(errorOf(await where(home, sub)).code).toBe("no-project");
  });

  test("init in the worktree's root registers the main checkout", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    const result = await init(home, wt);
    expect(result.exitCode).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({ name: nameOf(main), folders: [main] });
    const { id } = JSON.parse(result.stdout);
    expect(JSON.parse((await where(home, main)).stdout).id).toBe(id);
    expect(JSON.parse((await where(home, wt)).stdout).id).toBe(id);
  });

  test("init in the worktree's root, when the main checkout has a project, fails with project-exists", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    await init(home, main);
    expect(errorOf(await init(home, wt)).code).toBe("project-exists");
    expect(projectFolders(home)).toHaveLength(1);
  });

  test("a folder registered by itself wins over its main checkout", async () => {
    const home = freshHome();
    const { main, wt } = repoWithWorktree();
    await init(home, main, "--name", "main");
    const other = workFolder();
    const { id } = JSON.parse((await init(home, other, "--name", "other")).stdout);
    addFolder(id, wt, { env: { HACOPA_HOME: home } });
    expect(JSON.parse((await where(home, wt)).stdout).id).toBe(id);
  });
});

describe("hacopa project list", () => {
  test("lists each project with its id, name and folders; --json gives an array", async () => {
    const home = freshHome();
    expect(await run(["project", "list", "--json"], { home })).toMatchObject({
      exitCode: 0,
      stdout: "[]\n",
    });
    const a = realpathSync(workFolder());
    const b = realpathSync(workFolder());
    const one = JSON.parse((await init(home, a, "--name", "one")).stdout);
    await init(home, b, "--link", "one");
    const two = JSON.parse((await init(home, workFolder(), "--name", "two")).stdout);
    const json = await run(["project", "list", "--json"], { home });
    expect(JSON.parse(json.stdout)).toEqual([
      { id: one.id, name: "one", folders: [a, b] },
      { id: two.id, name: "two", folders: two.folders },
    ]);
    const text = await run(["project", "list"], { home });
    expect(text.stdout).toBe(`${one.id}  one  ${a}  ${b}\n${two.id}  two  ${two.folders[0]}\n`);
  });
});
