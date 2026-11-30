import { describe, expect, test } from "bun:test";
import { leafName } from "../../../src/core/doc-tree.ts";
import type { FolderRecord } from "../../../src/core/folder.ts";
import type { PageSummary } from "../../../src/core/page.ts";
import {
  type DocsData,
  type DocsPageState,
  docsPageAfter,
  folderAt,
  revealing,
  startSelection,
} from "../../../src/tui/state/docs.ts";

const TIME = "2026-01-01T00:00:00.000Z";

/** Folders by path with ids from 1, pages by name and folder with ids from 1. */
function data(paths: readonly string[], pages: readonly [string, string | null][]): DocsData {
  const folders: FolderRecord[] = paths.map((path, index) => ({
    id: index + 1,
    name: leafName(path),
    path,
    pages: 0,
  }));
  const summaries: PageSummary[] = pages.map(([name, folder], index) => ({
    id: index + 1,
    name,
    folder,
    created: TIME,
    updated: TIME,
    etag: `e${index}`,
  }));
  return { folders, pages: summaries };
}

function without(source: DocsData, page: string): DocsData {
  return { ...source, pages: source.pages.filter((each) => each.name !== page) };
}

// Tree order: A, A/Inner (1), A/Inner/Deep, A/Mid, Top.
const SAMPLE = data(
  ["A", "A/Inner"],
  [
    ["Deep", "A/Inner"],
    ["Mid", "A"],
    ["Top", null],
  ],
);

function state(selected: DocsPageState["selected"], closed: number[] = []): DocsPageState {
  return { selected, closed: new Set(closed) };
}

describe("the Docs page's selection", () => {
  test("starts on the first page in tree order, else the first row, else none", () => {
    expect(startSelection(SAMPLE, new Set())).toEqual({ kind: "page", id: 1 });
    expect(startSelection(data(["Empty"], []), new Set())).toEqual({ kind: "folder", id: 1 });
    expect(startSelection(data([], []), new Set())).toBeNull();
  });

  test("a page that is gone hands the selection to the next row, else the previous one", () => {
    const deep = state({ kind: "page", id: 1 });
    expect(docsPageAfter(SAMPLE, without(SAMPLE, "Deep"), deep).selected).toEqual({
      kind: "page",
      id: 2,
    });
    const top = state({ kind: "page", id: 3 });
    expect(docsPageAfter(SAMPLE, without(SAMPLE, "Top"), top).selected).toEqual({
      kind: "page",
      id: 2,
    });
  });

  test("a folder that is gone with all below it hands the selection to the row after them", () => {
    const after = { folders: [], pages: SAMPLE.pages.filter((page) => page.name === "Top") };
    for (const closed of [[], [1]]) {
      const folder = state({ kind: "folder", id: 1 }, closed);
      expect(docsPageAfter(SAMPLE, after, folder).selected).toEqual({ kind: "page", id: 3 });
    }
  });

  test("a selection a closed folder hides shows on that folder; the closed folders that are gone drop out", () => {
    const deep = state({ kind: "page", id: 1 }, [1, 99]);
    expect(docsPageAfter(SAMPLE, SAMPLE, deep)).toEqual(state({ kind: "folder", id: 1 }, [1]));
  });

  test("with nothing left the selection is none", () => {
    expect(docsPageAfter(SAMPLE, data([], []), state({ kind: "page", id: 3 })).selected).toBeNull();
  });

  test("a refresh that changes nothing leaves the page's state as it was", () => {
    const page = state({ kind: "page", id: 2 });
    expect(docsPageAfter(SAMPLE, SAMPLE, page)).toEqual(page);
  });

  test("revealing opens every closed folder above a row; a new row goes in the selected folder", () => {
    expect(revealing(SAMPLE, new Set([1, 2]), { kind: "page", id: 1 })).toEqual(new Set());
    expect(revealing(SAMPLE, new Set([2]), { kind: "folder", id: 2 })).toEqual(new Set([2]));
    expect(folderAt(SAMPLE, { kind: "page", id: 1 })?.path).toBe("A/Inner");
    expect(folderAt(SAMPLE, { kind: "folder", id: 1 })?.path).toBe("A");
    expect(folderAt(SAMPLE, { kind: "page", id: 3 })).toBeNull();
    expect(folderAt(SAMPLE, null)).toBeNull();
  });
});
