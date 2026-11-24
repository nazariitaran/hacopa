import { describe, expect, test } from "bun:test";
import {
  createFolder,
  deleteFolder,
  getFolder,
  listFolders,
  moveFolder,
  renameFolder,
} from "../../src/service/folders.ts";
import {
  createPage,
  deletePage,
  getPage,
  listPages,
  movePage,
  readAllPages,
  renamePage,
  writePageBody,
} from "../../src/service/pages.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

describe("the page and folder services", () => {
  test("write at the service's clock: a body write and a rename move updated, a move does not", async () => {
    await withProject(async (project) => {
      await createFolder(project, "Guide/Setup");
      const before = Date.now();
      const page = await createPage(project, { name: "Install", folder: "guide/setup" });
      expect(page.created).toBe(page.updated);
      expect(Date.parse(page.created)).toBeGreaterThanOrEqual(before);
      expect(Date.parse(page.created)).toBeLessThanOrEqual(Date.now());

      const written = await writePageBody(project, "install", "# Install\n", page.etag);
      expect(Date.parse(written.updated)).toBeGreaterThan(Date.parse(page.updated));
      const stale = await rejectionOf(writePageBody(project, page.id, "lost", page.etag));
      expect(stale.code).toBe("conflict");

      const renamed = await renamePage(project, page.id, "Setup");
      expect(Date.parse(renamed.updated)).toBeGreaterThan(Date.parse(written.updated));
      expect(renamed.etag).not.toBe(written.etag);
      const moved = await movePage(project, "Setup", "");
      expect(moved).toEqual({ ...renamed, folder: null });

      expect(await getPage(project, "setup")).toEqual(moved);
      expect((await listPages(project)).map((p) => p.name)).toEqual(["Setup"]);
      expect((await readAllPages(project))[0]?.body).toBe("# Install\n");
      expect((await deletePage(project, "Setup")).deleted.id).toBe(page.id);
    });
  });

  test("create, rename, move and delete folders", async () => {
    await withProject(async (project) => {
      await createFolder(project, "Guide/Setup");
      await createFolder(project, "Notes");
      await createPage(project, { name: "Install", folder: "Guide/Setup" });
      expect((await renameFolder(project, "guide", "Manual")).path).toBe("Manual");
      expect((await moveFolder(project, "Manual/Setup", "Notes")).path).toBe("Notes/Setup");
      const cycle = await rejectionOf(moveFolder(project, "Notes", "Notes/Setup"));
      expect([cycle.code, cycle.details.rule]).toEqual(["validation", "folder-cycle"]);
      expect(await getFolder(project, "notes/setup")).toMatchObject({ pages: 1 });
      expect((await listFolders(project)).map((f) => f.path)).toEqual([
        "Manual",
        "Notes",
        "Notes/Setup",
      ]);
      expect(await deleteFolder(project, "Notes")).toMatchObject({
        folders: ["Notes/Setup"],
        pages: ["Install"],
      });
    });
  });
});
