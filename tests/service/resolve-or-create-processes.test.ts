import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { freshHome, projectFolders, registryOf, workFolder } from "../workspace.ts";

const WORKER = join(import.meta.dir, "resolve-or-create-worker.ts");

describe("8 processes resolving or creating the project of one new folder at once", () => {
  for (const round of [1, 2]) {
    test(`round ${round}: one creates the project and all eight get it`, async () => {
      const home = freshHome();
      const cwd = workFolder("repo");
      const env = { ...process.env, HACOPA_HOME: home } as Record<string, string>;
      const results = await Promise.all(
        Array.from({ length: 8 }, async () => {
          const child = Bun.spawn([process.execPath, WORKER], {
            cwd,
            env,
            stdin: "ignore",
            stdout: "pipe",
            stderr: "pipe",
          });
          const [stdout, stderr, exitCode] = await Promise.all([
            new Response(child.stdout).text(),
            new Response(child.stderr).text(),
            child.exited,
          ]);
          return { stdout, stderr, exitCode };
        }),
      );
      for (const result of results) expect(result).toMatchObject({ exitCode: 0, stderr: "" });
      const ids = new Set(results.map((result) => JSON.parse(result.stdout).id));
      expect(ids.size).toBe(1);
      const [id] = ids;
      expect(registryOf(home).projects.map((project) => [project.id, project.name])).toEqual([
        [id, "repo"],
      ]);
      expect(projectFolders(home)).toEqual([id]);
    }, 30_000);
  }
});
