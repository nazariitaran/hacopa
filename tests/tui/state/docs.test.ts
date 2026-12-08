import { describe, expect, test } from "bun:test";
import { leafName } from "../../../src/core/doc-tree.ts";
import type { FolderRecord } from "../../../src/core/folder.ts";
import type { PageSummary } from "../../../src/core/page.ts";
import {
  canUnarchive,
  type DocsData,
  type DocsPageState,
  docMatches,
  docsPageAfter,
  docsPageFiltered,
  docsPageOn,
  docsPageSelecting,
  docsView,
  folderAt,
  liveOpenThreads,
  revealing,
  shownDocRows,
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
    archived: false,
  }));
  const summaries: PageSummary[] = pages.map(([name, folder], index) => ({
    id: index + 1,
    name,
    folder,
    created: TIME,
    updated: TIME,
    etag: `e${index}`,
    archived: false,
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

function state(
  selected: DocsPageState["selected"],
  closed: number[] = [],
  query = "",
): DocsPageState {
  return { view: "live", query, selected, kept: null, closed: new Set(closed) };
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

describe("the Docs page's filter", () => {
  const labels = (page: DocsPageState) =>
    shownDocRows(SAMPLE, page).map((row) =>
      row.kind === "folder" ? `${row.folder.path}/` : row.page.name,
    );

  test("shows the pages and folders whose path holds every word, the folders above them, all open", () => {
    expect(docMatches(SAMPLE, " ")).toBeNull();
    expect(labels(state(null, [1, 2], "deep"))).toEqual(["A/", "A/Inner/", "Deep"]);
    // Words match anywhere in the path, ignoring case, in any order.
    expect(labels(state(null, [], "MID a"))).toEqual(["A/", "Mid"]);
    // A folder that matches shows everything in it.
    expect(labels(state(null, [], "inner"))).toEqual(["A/", "A/Inner/", "Deep"]);
    expect(labels(state(null, [], "nothing"))).toEqual([]);
  });

  test("a query that hides the selection moves it to the first page shown; clearing it opens the folders above the selection", () => {
    const top = state({ kind: "page", id: 3 }, [1]);
    const deep = docsPageFiltered(SAMPLE, top, "deep");
    expect(deep).toEqual(state({ kind: "page", id: 1 }, [1], "deep"));
    expect(docsPageFiltered(SAMPLE, deep, "de")).toEqual(state({ kind: "page", id: 1 }, [1], "de"));
    expect(docsPageFiltered(SAMPLE, deep, "nothing").selected).toBeNull();
    expect(docsPageFiltered(SAMPLE, deep, "")).toEqual(state({ kind: "page", id: 1 }));
    expect(docsPageFiltered(SAMPLE, state(null, [], "x"), "").selected).toEqual({
      kind: "page",
      id: 1,
    });
    // A folder shown only for a page in it gives the selection to that page; one that matches keeps it.
    const folder = state({ kind: "folder", id: 1 });
    expect(docsPageFiltered(SAMPLE, folder, "mid").selected).toEqual({ kind: "page", id: 2 });
    expect(docsPageFiltered(SAMPLE, folder, "a").selected).toEqual({ kind: "folder", id: 1 });
  });

  test("a row that drops out of the filter hands the selection to the next row it shows", () => {
    const filtered = state({ kind: "page", id: 1 }, [], "a");
    expect(docsPageAfter(SAMPLE, without(SAMPLE, "Deep"), filtered).selected).toEqual({
      kind: "page",
      id: 2,
    });
    const renamed = {
      ...SAMPLE,
      pages: SAMPLE.pages.map((page) => (page.id === 2 ? { ...page, name: "Gone" } : page)),
    };
    const mid = state({ kind: "page", id: 2 }, [], "mid");
    expect(docsPageAfter(SAMPLE, renamed, mid).selected).toBeNull();
    // The filter keeps every folder open: a closed one hides no row it shows.
    const closed = state({ kind: "page", id: 1 }, [1], "deep");
    expect(docsPageAfter(SAMPLE, SAMPLE, closed)).toBe(closed);
  });

  test("a row a write selects clears a filter that hides it and opens the folders above it", () => {
    const page = state({ kind: "page", id: 1 }, [1, 2], "deep");
    expect(docsPageSelecting(SAMPLE, page, { kind: "page", id: 2 })).toEqual(
      state({ kind: "page", id: 2 }, [2], ""),
    );
    expect(docsPageSelecting(SAMPLE, page, { kind: "folder", id: 2 })).toEqual(
      state({ kind: "folder", id: 2 }, [2], "deep"),
    );
  });
});

describe("the Docs page's views", () => {
  /**
   * Folders 1 Old, 2 Old/Inner, 3 Live, 4 Live/Sub; pages 1 Retired in Old/Inner, 2 Note in Old,
   * 3 Current in Live, 4 Shelved in Live/Sub, 5 Top at the top level. Old with all it holds and
   * Shelved are archived.
   */
  function archivedData(): DocsData {
    const base = data(
      ["Old/Inner", "Live/Sub"],
      [
        ["Retired", "Old/Inner"],
        ["Note", "Old"],
        ["Current", "Live"],
        ["Shelved", "Live/Sub"],
        ["Top", null],
      ],
    );
    const folders = [
      { ...(base.folders[0] as FolderRecord), id: 1, path: "Old", name: "Old" },
      { ...(base.folders[0] as FolderRecord), id: 2, path: "Old/Inner", name: "Inner" },
      { ...(base.folders[1] as FolderRecord), id: 3, path: "Live", name: "Live" },
      { ...(base.folders[1] as FolderRecord), id: 4, path: "Live/Sub", name: "Sub" },
    ].map((folder) => ({ ...folder, archived: folder.path.startsWith("Old") }));
    const pages = base.pages.map((page) => ({
      ...page,
      archived: page.folder?.startsWith("Old") === true || page.name === "Shelved",
    }));
    return { folders, pages };
  }

  function names(rows: ReturnType<typeof shownDocRows>): string[] {
    return rows.map((row) => (row.kind === "folder" ? row.folder.path : row.page.name));
  }

  test("live lists the live rows; archived lists the archived ones with the folders that hold them", () => {
    const all = archivedData();
    const page = (view: "live" | "archived") => ({ view, query: "", closed: new Set<number>() });
    expect(names(shownDocRows(all, page("live")))).toEqual(["Live", "Live/Sub", "Current", "Top"]);
    expect(names(shownDocRows(all, page("archived")))).toEqual([
      "Live",
      "Live/Sub",
      "Shelved",
      "Old",
      "Old/Inner",
      "Retired",
      "Note",
    ]);
    expect(docsView(all, "archived")).toBe(docsView(all, "archived"));
  });

  test("a view switch keeps a selection the view shows, else starts on its first page", () => {
    const all = archivedData();
    const live: DocsPageState = { ...state({ kind: "folder", id: 3 }), view: "live" };
    expect(docsPageOn(all, live, "archived")).toMatchObject({
      view: "archived",
      selected: { kind: "folder", id: 3 },
    });
    const onPage: DocsPageState = { ...state({ kind: "page", id: 3 }), view: "live" };
    expect(docsPageOn(all, onPage, "archived")).toMatchObject({
      view: "archived",
      selected: { kind: "page", id: 4 },
    });
    expect(docsPageOn(all, onPage, "live")).toBe(onPage);
  });

  test("each view goes back to where its tree was", () => {
    const all = archivedData();
    const live: DocsPageState = { ...state({ kind: "page", id: 5 }), view: "live" };
    const archived = docsPageOn(all, live, "archived");
    expect(archived).toMatchObject({
      selected: { kind: "page", id: 4 },
      kept: { kind: "page", id: 5 },
    });
    const moved = { ...archived, selected: { kind: "page", id: 1 } as const };
    const back = docsPageOn(all, moved, "live");
    expect(back).toMatchObject({
      view: "live",
      selected: { kind: "page", id: 5 },
      kept: { kind: "page", id: 1 },
    });
    expect(docsPageOn(all, back, "archived").selected).toEqual({ kind: "page", id: 1 });
  });

  test("a row kept for a view that it has left gives way to where that view starts", () => {
    const all = archivedData();
    const page: DocsPageState = {
      ...state({ kind: "page", id: 1 }),
      view: "archived",
      kept: { kind: "page", id: 4 },
    };
    expect(docsPageOn(all, page, "live").selected).toEqual({ kind: "page", id: 3 });
  });

  test("a write that turns the view keeps the selection it leaves for the way back", () => {
    const all = archivedData();
    const live: DocsPageState = { ...state({ kind: "page", id: 3 }), view: "live" };
    expect(docsPageSelecting(all, live, { kind: "page", id: 1 }).kept).toEqual({
      kind: "page",
      id: 3,
    });
  });

  test("selecting a row turns the view to the one that shows it", () => {
    const all = archivedData();
    const live: DocsPageState = { ...state({ kind: "page", id: 3 }), view: "live" };
    expect(docsPageSelecting(all, live, { kind: "page", id: 1 })).toMatchObject({
      view: "archived",
      selected: { kind: "page", id: 1 },
    });
    const archived: DocsPageState = { ...live, view: "archived" };
    expect(docsPageSelecting(all, archived, { kind: "page", id: 5 }).view).toBe("live");
    expect(docsPageSelecting(all, archived, { kind: "folder", id: 3 }).view).toBe("archived");
  });

  test("an archived page always comes back on its own, a folder only when its folder is live", () => {
    const all = archivedData();
    expect(canUnarchive(all, { kind: "folder", id: 1 })).toBe(true);
    expect(canUnarchive(all, { kind: "folder", id: 2 })).toBe(false);
    expect(canUnarchive(all, { kind: "page", id: 1 })).toBe(true);
    expect(canUnarchive(all, { kind: "page", id: 4 })).toBe(true);
    expect(canUnarchive(all, { kind: "page", id: 3 })).toBe(false);
  });

  test("the Inbox counts the open threads of live pages only", () => {
    const all = archivedData();
    expect(
      liveOpenThreads({ pages: all.pages, openThreadCounts: { 1: 2, 3: 1, 4: 5, 5: 1 } }),
    ).toBe(2);
  });
});
