import { describe, expect, test } from "bun:test";
import { FolderTree, parseFolderPath } from "../../../src/core/entities/folder.ts";
import { catchHacopaError } from "../../hacopa-error.ts";

// 1 Guide, 2 Guide/Setup, 3 Guide/Setup/Linux, 4 Guide/apps, 5 Notes, 6 Notes/Setup
const TREE = new FolderTree([
  { id: 5, parentId: null, name: "Notes", archived: false },
  { id: 3, parentId: 2, name: "Linux", archived: false },
  { id: 1, parentId: null, name: "Guide", archived: false },
  { id: 2, parentId: 1, name: "Setup", archived: false },
  { id: 4, parentId: 1, name: "apps", archived: false },
  { id: 6, parentId: 5, name: "Setup", archived: false },
]);

describe("a folder path", () => {
  test("is the names from the top level down; the empty path is the top level", () => {
    expect(parseFolderPath("Guide/Setup/Linux")).toEqual(["Guide", "Setup", "Linux"]);
    expect(parseFolderPath("")).toEqual([]);
  });

  test("each name follows the folder name rules", () => {
    for (const path of ["/", "a/", "/a", "a//b", "a/#b", "a/b|c", "a/\n", `a/${"x".repeat(81)}`]) {
      const error = catchHacopaError(() => parseFolderPath(path));
      expect([path, error.code, error.details]).toEqual([
        path,
        "validation",
        { rule: "folder-name" },
      ]);
    }
  });
});

describe("the folder tree", () => {
  test("finds a folder by path ignoring case, and gives its path as stored", () => {
    expect(TREE.find(["GUIDE", "setup", "linux"])?.id).toBe(3);
    expect(TREE.addressed("notes/SETUP").id).toBe(6);
    expect(TREE.addressed(2).id).toBe(2);
    expect(TREE.path(3)).toBe("Guide/Setup/Linux");
    expect(TREE.target("")).toBeNull();
    expect(TREE.target("guide")).toBe(1);
  });

  test("a missing folder is not-found when addressed and unknown-folder as a target", () => {
    expect(catchHacopaError(() => TREE.addressed("Guide/Nope")).details).toEqual({
      path: "Guide/Nope",
    });
    expect(catchHacopaError(() => TREE.addressed("")).code).toBe("not-found");
    expect(catchHacopaError(() => TREE.target(7)).details).toEqual({
      rule: "unknown-folder",
      id: 7,
    });
  });

  test("a path with a name no folder could have is not found, not a name error", () => {
    for (const path of ["Guide/", "/Guide", "Guide//Setup", " ", "#x", "a|b"]) {
      const addressed = catchHacopaError(() => TREE.addressed(path));
      expect([path, addressed.code, addressed.details]).toEqual([path, "not-found", { path }]);
      const target = catchHacopaError(() => TREE.target(path));
      expect([path, target.code, target.details]).toEqual([
        path,
        "validation",
        { rule: "unknown-folder", path },
      ]);
    }
  });

  test("lists folders in tree order, siblings by name ignoring case", () => {
    expect(TREE.below(null).map((f) => TREE.path(f.id))).toEqual([
      "Guide",
      "Guide/apps",
      "Guide/Setup",
      "Guide/Setup/Linux",
      "Notes",
      "Notes/Setup",
    ]);
    expect(TREE.below(1).map((f) => f.id)).toEqual([4, 2, 3]);
  });

  test("orders pages by folder, the folders' pages before the folder's own", () => {
    const pages = [
      { folderId: null, name: "b" },
      { folderId: 1, name: "Z" },
      { folderId: 3, name: "x" },
      { folderId: null, name: "A" },
      { folderId: 1, name: "y" },
      { folderId: 6, name: "w" },
    ];
    expect(TREE.orderPages(pages).map((p) => p.name)).toEqual(["x", "y", "Z", "w", "A", "b"]);
    expect(TREE.orderPages(pages, 1).map((p) => p.name)).toEqual(["x", "y", "Z"]);
  });

  test("refuses a move into the folder itself or below it", () => {
    for (const target of [1, 2, 3, 4]) {
      expect(catchHacopaError(() => TREE.checkMove(1, target)).details).toEqual({
        rule: "folder-cycle",
      });
    }
    for (const target of [null, 5, 6]) expect(() => TREE.checkMove(1, target)).not.toThrow();
    expect(() => TREE.checkMove(3, 1)).not.toThrow();
  });
});
