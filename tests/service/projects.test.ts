import { describe, expect, spyOn, test } from "bun:test";
import { realpathSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { storeOf } from "../../src/service/handle.ts";
import {
  createProject,
  dataFolderOf,
  defaultNameFor,
  findProjectIdByName,
  linkFolder,
  listProjects,
  openProject,
  renameProject,
  resolveOrCreateProject,
  resolveProject,
} from "../../src/service/projects.ts";
import { catchHacopaError } from "../hacopa-error.ts";
import { freshHome, repoWithWorktree, workFolder } from "../workspace.ts";

describe("service/projects", () => {
  test("dataFolderOf and defaultNameFor report paths and default project names", () => {
    const home = freshHome();
    expect(dataFolderOf({ HACOPA_HOME: home })).toBe(home);

    const cwd = workFolder("my-app");
    expect(defaultNameFor(cwd)).toBe("my-app");

    const { wt } = repoWithWorktree();
    expect(defaultNameFor(wt)).toBe("main");
  });

  test("creating, listing, finding by name and resolving projects", async () => {
    const env = { HACOPA_HOME: freshHome() };
    expect(listProjects(env)).toEqual([]);

    const missingEmpty = catchHacopaError(() => findProjectIdByName("demo", env));
    expect(missingEmpty.code).toBe("not-found");
    expect(missingEmpty.message).toContain("there are no projects");

    const dirA = workFolder("alpha");
    const created = await createProject({ cwd: dirA, env });
    expect(created.project.name).toBe("alpha");
    expect(created.folder).toBe(realpathSync(dirA));
    expect(listProjects(env)).toEqual([created.project]);
    expect(findProjectIdByName("ALPHA", env)).toBe(created.project.id);

    const missingSome = catchHacopaError(() => findProjectIdByName("beta", env));
    expect(missingSome.code).toBe("not-found");
    expect(missingSome.message).toContain("the projects: alpha");
    expect(missingSome.details).toEqual({ name: "beta", projects: ["alpha"] });

    // Resolve by explicit --project, by cwd, and via symlink to cwd.
    expect(resolveProject({ cwd: "/", env, project: "ALPHA" })).toEqual(created.project);
    expect(resolveProject({ cwd: dirA, env })).toEqual(created.project);
    const link = join(workFolder(), "alias");
    symlinkSync(dirA, link);
    expect(resolveProject({ cwd: link, env })).toEqual(created.project);

    // Subfolders and nonexistent directories do not resolve a project.
    const sub = join(dirA, "sub");
    const noProj = catchHacopaError(() => resolveProject({ cwd: sub, env }));
    expect(noProj.code).toBe("no-project");
    expect(noProj.details).toEqual({ projects: ["alpha"] });
  });

  test("createProject refuses duplicate folder, taken name and invalid name", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const dirA = workFolder("a");
    const dirB = workFolder("b");
    await createProject({ cwd: dirA, env, name: "Demo" });

    const sameFolder = await catchHacopaError(createProject({ cwd: dirA, env, name: "Other" }));
    expect(sameFolder.code).toBe("project-exists");

    const sameName = await catchHacopaError(createProject({ cwd: dirB, env, name: "demo" }));
    expect(sameName.code).toBe("name-taken");

    const badName = await catchHacopaError(createProject({ cwd: dirB, env, name: "  " }));
    expect(badName.code).toBe("validation");
  });

  test("resolveOrCreateProject creates a project named after the folder, with a random suffix on a clash", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const myApp = workFolder("my app");
    const first = await resolveOrCreateProject({ cwd: myApp, env });
    expect(first.name).toBe("my-app");
    expect(await resolveOrCreateProject({ cwd: myApp, env })).toEqual(first);

    await createProject({ cwd: workFolder("x"), env, name: "Repo" });
    const names = new Set<string>();
    for (let round = 0; round < 5; round += 1) {
      const project = await resolveOrCreateProject({ cwd: workFolder("repo"), env });
      expect(project.name).toMatch(/^repo-[a-z]{3}$/);
      names.add(project.name);
    }
    expect(names.size).toBe(5);

    const { wt } = repoWithWorktree();
    const shared = await resolveOrCreateProject({ cwd: wt, env });
    expect(shared.name).toBe("main");
    expect(resolveProject({ cwd: wt, env })).toEqual(shared);
  });

  test("resolveOrCreateProject gives up with name-taken when every suffix it tries is taken", async () => {
    const env = { HACOPA_HOME: freshHome() };
    await createProject({ cwd: workFolder("a"), env, name: "repo" });
    await createProject({ cwd: workFolder("b"), env, name: "repo-aaa" });
    const random = spyOn(Math, "random").mockReturnValue(0);
    const failure = await catchHacopaError(
      resolveOrCreateProject({ cwd: workFolder("repo"), env }),
    ).finally(() => random.mockRestore());
    expect(failure.code).toBe("name-taken");
    expect(listProjects(env).map((project) => project.name)).toEqual(["repo", "repo-aaa"]);
  });

  test("linkFolder adds a second folder and refuses unknown projects or already-registered folders", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const dirA = workFolder("a");
    const dirB = workFolder("b");
    const dirC = workFolder("c");
    const first = await createProject({ cwd: dirA, env, name: "First" });
    await createProject({ cwd: dirC, env, name: "Second" });

    const linked = linkFolder({ cwd: dirB, env, project: "first" });
    expect(linked.project.id).toBe(first.project.id);
    expect(linked.project.folders).toEqual([realpathSync(dirA), realpathSync(dirB)]);
    expect(resolveProject({ cwd: dirB, env }).id).toBe(first.project.id);

    expect(catchHacopaError(() => linkFolder({ cwd: dirC, env, project: "First" })).code).toBe(
      "project-exists",
    );
    expect(
      catchHacopaError(() => linkFolder({ cwd: workFolder("d"), env, project: "Nope" })).code,
    ).toBe("not-found");
  });

  test("a linked git worktree registers and resolves its main checkout's project", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const { main, wt } = repoWithWorktree();

    const created = await createProject({ cwd: wt, env, name: "Repo" });
    expect(created.folder).toBe(main);
    expect(created.project.folders).toEqual([main]);
    expect(resolveProject({ cwd: wt, env })).toEqual(created.project);
    expect(resolveProject({ cwd: main, env })).toEqual(created.project);
  });

  test("openProject and renameProject keep database and registry in sync", async () => {
    const env = { HACOPA_HOME: freshHome() };
    const dirA = workFolder("a");
    const dirB = workFolder("b");
    const first = await createProject({ cwd: dirA, env, name: "Alpha" });
    await createProject({ cwd: dirB, env, name: "Beta" });

    const handle = await openProject(first.project, env);
    try {
      expect(await storeOf(handle).getProject()).toEqual({ id: first.project.id, name: "Alpha" });

      const renamed = await renameProject(handle, "Gamma", env);
      expect(renamed.name).toBe("Gamma");
      expect(await storeOf(handle).getProject()).toEqual({ id: first.project.id, name: "Gamma" });
      expect(findProjectIdByName("gamma", env)).toBe(first.project.id);

      // Case-only rename of own name is allowed.
      const recased = await renameProject(handle, "GAMMA", env);
      expect(recased.name).toBe("GAMMA");

      // Taken or invalid names are refused.
      expect((await catchHacopaError(renameProject(handle, "beta", env))).code).toBe("name-taken");
      expect((await catchHacopaError(renameProject(handle, "a\tb", env))).code).toBe("validation");
    } finally {
      await handle.close();
    }
  });
});
