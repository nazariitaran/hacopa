import { expect, test } from "bun:test";
import { listFolders } from "../../src/service/folders.ts";
import { listPages, readAllPages } from "../../src/service/pages.ts";
import { openProject, resolveProject } from "../../src/service/projects.ts";
import { buildPageFixture } from "../fixtures/pages.ts";
import { freshHome } from "../workspace.ts";

test("a project with 1,000 pages in 100 folders up to 4 deep lists them all", async () => {
  const fixture = await buildPageFixture({
    home: freshHome(),
    body: (n, name) => (n % 10 === 0 ? null : `# ${name}\n\nSee [[Page ${n}]].\n`),
  });
  const found = resolveProject({ cwd: "/", env: fixture.env, project: "pages" });
  const project = await openProject(found, fixture.env);
  try {
    const folders = await listFolders(project);
    expect(folders.length).toBe(100);
    expect(new Set(folders.map((f) => f.path))).toEqual(new Set(fixture.folders));
    expect(Math.max(...folders.map((f) => f.path.split("/").length))).toBe(4);
    expect(folders.reduce((sum, f) => sum + f.pages, 0)).toBeGreaterThan(900);

    const pages = await listPages(project);
    expect(pages.length).toBe(1000);
    const expected = new Map(fixture.pages.map((p) => [p.name, p.folder]));
    for (const page of pages) expect(page.folder).toBe(expected.get(page.name) ?? null);
    expect(pages.some((p) => p.folder === null)).toBe(true);

    const bodies = await readAllPages(project);
    expect(bodies.map((p) => p.name)).toEqual(pages.map((p) => p.name));
    const page = bodies.find((p) => p.name === "Page 2");
    expect(page?.body).toBe("# Page 2\n\nSee [[Page 1]].\n");
    expect(bodies.find((p) => p.name === "Page 1")?.body).toBeNull();
  } finally {
    await project.close();
  }
}, 30_000);
