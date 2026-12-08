import { describe, expect, test } from "bun:test";
import {
  buildDocTree,
  type DocTreeRow,
  isWithin,
  leafName,
  parentPath,
  rowIndex,
  selectionOf,
} from "../../src/core/doc-tree.ts";
import type { FolderRecord } from "../../src/core/folder.ts";
import type { PageSummary } from "../../src/core/page.ts";

const TIME = "2026-01-01T00:00:00.000Z";

function folders(...paths: string[]): FolderRecord[] {
  return paths.map((path, index) => ({
    id: index + 1,
    name: leafName(path),
    path,
    pages: 0,
    archived: false,
  }));
}

function pages(...entries: [name: string, folder: string | null][]): PageSummary[] {
  return entries.map(([name, folder], index) => ({
    id: index + 1,
    name,
    folder,
    created: TIME,
    updated: TIME,
    etag: `e${index}`,
    archived: false,
  }));
}

function outline(rows: readonly DocTreeRow[]): string[] {
  return rows.map((row) => {
    const name = row.kind === "folder" ? row.folder.name : row.page.name;
    return `${"  ".repeat(row.depth)}${row.kind}:${name}`;
  });
}

describe("folder paths", () => {
  test("parentPath and leafName split a path at its last separator", () => {
    expect(parentPath("Guides/Deep/Inner")).toBe("Guides/Deep");
    expect(parentPath("Guides")).toBe("");
    expect(leafName("Guides/Deep/Inner")).toBe("Inner");
    expect(leafName("Guides")).toBe("Guides");
  });

  test("isWithin holds for the folder and what is below it, not a folder that shares a prefix", () => {
    expect(isWithin("Guides", "Guides")).toBe(true);
    expect(isWithin("Guides/Deep", "Guides")).toBe(true);
    expect(isWithin("Guidesx", "Guides")).toBe(false);
  });
});

describe("buildDocTree", () => {
  test("folders first, then pages, each by name; closed folders hide their contents", () => {
    const tree = folders("Guides", "Guides/Deep", "Archive");
    const list = pages(["Top", null], ["Setup", "Guides"], ["Inner", "Guides/Deep"]);

    const open = buildDocTree(tree, list);
    expect(outline(open)).toEqual([
      "folder:Archive",
      "folder:Guides",
      "  folder:Deep",
      "    page:Inner",
      "  page:Setup",
      "page:Top",
    ]);
    expect(open.find((row) => row.kind === "folder" && row.folder.path === "Guides")).toMatchObject(
      { kind: "folder", open: true, pageCount: 2, folderCount: 1 },
    );

    const closed = buildDocTree(tree, list, new Set([1]));
    expect(outline(closed)).toEqual(["folder:Archive", "folder:Guides", "page:Top"]);
    expect(closed[1]).toMatchObject({ kind: "folder", open: false, pageCount: 2 });
  });

  test("a page or folder whose folder the list misses goes in the closest folder above it", () => {
    const tree = folders("A");
    const list = pages(["Page", "A/B/C"], ["Lost", "Gone"]);
    expect(outline(buildDocTree(tree, list))).toEqual(["folder:A", "  page:Page", "page:Lost"]);
    expect(outline(buildDocTree(folders("A", "A/B/C"), []))).toEqual(["folder:A", "  folder:C"]);
  });

  test("sorts each level by name ignoring case: apple, Banana, Ärger", () => {
    const tree = folders("Ärger", "apple", "Banana");
    const list = pages(["Ärger", null], ["Banana", null], ["apple", null]);
    expect(outline(buildDocTree(tree, list))).toEqual([
      "folder:apple",
      "folder:Banana",
      "folder:Ärger",
      "page:apple",
      "page:Banana",
      "page:Ärger",
    ]);
  });

  test("an empty folder is listed, and a row is found by its selection", () => {
    const rows = buildDocTree(folders("Empty"), pages(["Page", null]));
    expect(outline(rows)).toEqual(["folder:Empty", "page:Page"]);
    expect(selectionOf(rows[1])).toEqual({ kind: "page", id: 1 });
    expect(rowIndex(rows, { kind: "page", id: 1 })).toBe(1);
    expect(rowIndex(rows, { kind: "folder", id: 1 })).toBe(0);
    expect(rowIndex(rows, { kind: "page", id: 9 })).toBe(-1);
    expect(rowIndex(rows, null)).toBe(-1);
  });
});
