import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer } from "@opentui/react";
import { type Ref, useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { type DocSelection, type DocTreeRow, rowIndex, selectionOf } from "../../core/doc-tree.ts";
import type { Icons } from "../../core/icons.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { filterControl } from "../commands/filter-commands.ts";
import { useKeyHint } from "../commands/key-hint.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import {
  DOCS_VIEWS,
  type DocsPageState,
  type DocsView,
  docMatches,
  docRows,
  docsView,
  folderOf,
  isFiltering,
  pageOf,
  rowKey,
  shownDocRows,
  shownDocRowsWithCounts,
} from "../state/docs.ts";
import { filterCount } from "../state/filter.ts";
import { useColours, useIcons } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl } from "../widgets/controls.ts";
import { FilterBar } from "../widgets/filter-bar.tsx";
import {
  FIND_TARGETS,
  type FindTargetControl,
  READER_FIND_OPEN_LAYER,
} from "../widgets/markdown/commands.ts";
import { MAX_READER_WIDTH } from "../widgets/markdown/reader-model.ts";
import type { RowKey } from "../widgets/rows.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { ScrollText } from "../widgets/scroll-text.tsx";
import type { Tab } from "../widgets/tabs.tsx";
import { Tree, type TreeNode } from "../widgets/tree.tsx";
import {
  DOCS_FILTER_LAYER,
  DOCS_FILTERS,
  DOCS_PAGES,
  DOCS_TREE_LAYER,
  type DocsPageControl,
} from "./commands.ts";
import { count } from "./doc-actions.ts";
import { PageView } from "./page-view.tsx";

/** The Docs page's views, as tabs in the header. */
export const DOCS_TABS: readonly Tab[] = DOCS_VIEWS.map((view) => ({
  key: view,
  label: view === "live" ? "Live" : "Archived",
}));

/** Below this width the tree fills the page, and a page opens on a screen of its own. */
export const NARROW_BELOW = 72;
/** The tree's baseline width beside the page, at most a third of it. */
export const TREE_WIDTH = 30;
/** The tree's widest width once the page has slack past a full-width reader. */
export const WIDE_TREE_WIDTH = 44;
/** Outer shell borders (2) plus reader borders, side padding and scrollbar (5). */
const READER_CHROME = 7;

/** Tree width beside the page: baseline 30 (at most 1/3), growing up to 44 once the reader reaches its cap. */
export function treeWidthFor(width: number): number {
  const third = Math.floor(width / 3);
  const spare = width - (MAX_READER_WIDTH + READER_CHROME);
  return Math.min(WIDE_TREE_WIDTH, third, Math.max(TREE_WIDTH, spare));
}

type Part = "tree" | "page" | "filter";

const NO_MATCH = "No page matches the filter";
/** What the tree, narrower than the page beside it, says for that. */
const NO_MATCH_SHORT = "No match";

interface DocNode extends TreeNode {
  readonly key: string;
}

const NONE_CLOSED: ReadonlySet<number> = new Set();

/** What the archived view says with nothing in it; nothing is made there. */
const ARCHIVED_HINT = {
  short: "Nothing archived",
  long: "Nothing archived",
  folder: "Nothing archived in it",
} as const;

/** The rows the tree shows now, read from the state at the moment a key runs. */
function shownNow(app: AppStore): readonly DocTreeRow[] {
  const { project, docsPage } = app.getState();
  return project === null ? [] : shownDocRows(project, docsPage);
}

function threadBadge(openCount: number): string {
  return `(${openCount})`;
}

function nodeOf(
  row: DocTreeRow,
  icons: Icons,
  closed: ReadonlySet<number>,
  changedPages: ReadonlySet<number>,
  archivedView: boolean,
): DocNode {
  if (row.kind === "folder") {
    const isClosed = closed.has(row.folder.id);
    return {
      key: rowKey({ kind: "folder", id: row.folder.id }),
      depth: row.depth,
      icon: isClosed ? icons.folder : icons.folderOpen,
      iconColour: "iconFolder",
      label: row.folder.name,
      // In the archived view the archived folders are muted, so the live ones that hold them stand out.
      ...(archivedView && row.folder.archived ? { muted: true } : {}),
      ...(isClosed && row.openThreadCount > 0 ? { badge: threadBadge(row.openThreadCount) } : {}),
    };
  }
  return {
    key: rowKey({ kind: "page", id: row.page.id }),
    depth: row.depth,
    icon: icons.page,
    iconColour: "iconPage",
    label: row.page.name,
    ...(row.openThreadCount > 0 ? { badge: threadBadge(row.openThreadCount) } : {}),
    ...(changedPages.has(row.page.id) ? { changed: true } : {}),
  };
}

/** The row a tree key names. */
function selectionOfKey(key: RowKey): DocSelection | null {
  const text = String(key);
  const id = Number(text.slice(1));
  if (!Number.isSafeInteger(id)) return null;
  return text.startsWith("f") ? { kind: "folder", id } : { kind: "page", id };
}

/**
 * How to make the first page, with the keys the user has: short for the tree, long beside it; and
 * how to make one in an empty folder.
 */
function useCreateHint(): {
  readonly short: string;
  readonly long: string;
  readonly folder: string;
} {
  const page = useKeyHint("docs.new-page");
  const folder = useKeyHint("docs.new-folder");
  const parts = [
    ...(page === undefined ? [] : [`${page} makes a page`]),
    ...(folder === undefined ? [] : [`${folder} a folder`]),
  ];
  return {
    short: page === undefined ? "No pages yet" : `No pages: ${page} makes one`,
    long: parts.length === 0 ? "No pages yet" : `No pages yet: ${parts.join(", ")}`,
    folder: page === undefined ? "An empty folder" : `An empty folder: ${page} makes a page in it`,
  };
}

/**
 * The Docs page: the tree, and beside it the selected page. The selection and the closed folders
 * are the app state's, so another page or a refresh in between keeps them; which part has focus is
 * the page's own, and the tree has it when the page opens.
 */
export function DocsPage() {
  const app = useAppStore();
  const state = useAppState();
  const { isTop, active } = useScreen();
  const project = state?.project ?? null;
  if (app === undefined || state === undefined || project === null) return null;
  return (
    <Docs
      app={app}
      project={project}
      page={state.docsPage}
      changedPages={state.refreshChanges.pages}
      changedThreadComments={state.refreshChanges.threadComments}
      isTop={isTop}
      active={active}
    />
  );
}

function Docs(props: {
  app: AppStore;
  project: ProjectState;
  page: DocsPageState;
  changedPages: ReadonlySet<number>;
  changedThreadComments: ReadonlySet<number>;
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, project, page, changedPages, changedThreadComments, isTop, active } = props;
  const icons = useIcons();
  const { width } = useScreenSize();
  const narrow = width < NARROW_BELOW;
  const box = useRef<BoxRenderable | null>(null);
  const renderer = useRenderer();
  const [part, setShownPart] = useState<Part>("tree");
  const treeBox = useRef<BoxRenderable | null>(null);
  const filterBox = useRef<BoxRenderable | null>(null);
  const pageFind = useRef<FindTargetControl | null>(null);
  // Key handlers read the part here, set in the same call as the React state, so two keys with no
  // frame between them each see the one before.
  const partNow = useRef<Part>("tree");
  const setPart = useCallback((next: Part) => {
    partNow.current = next;
    setShownPart(next);
  }, []);
  const shownPart: Part = narrow && part === "page" ? "tree" : part;
  // Where focus lands in the page when a key brings it there.
  const [entry, setEntry] = useState<Step | undefined>(undefined);

  const control = useMemo<DocsPageControl>(() => {
    const narrowNow = () => renderer.width < NARROW_BELOW;
    return {
      narrow: narrowNow,
      pageFocused: () => !narrowNow() && partNow.current === "page",
      switchPart(step) {
        const next = partNow.current === "page" ? "tree" : "page";
        setEntry(next === "page" ? step : undefined);
        setPart(next);
      },
    };
  }, [renderer, setPart]);
  const pageFocused = isTop && shownPart === "page";
  // Once the page holds focus, a later return (as from a screen pushed over this one) keeps its stop.
  useLayoutEffect(() => {
    if (pageFocused && entry !== undefined) setEntry(undefined);
  }, [pageFocused, entry]);
  const filter = useMemo(
    () =>
      filterControl({
        inFilter: () => partNow.current === "filter",
        focus: (inFilter) => setPart(inFilter ? "filter" : "tree"),
        query: () => app.getState().docsPage.query,
        setQuery: (query) => app.actions.filterDocs(query),
        rows: () => shownNow(app).length,
        move(step) {
          const rows = shownNow(app);
          if (rows.length === 0) return false;
          const at = rowIndex(rows, app.getState().docsPage.selected);
          const next = rows[Math.max(0, Math.min(rows.length - 1, at + step))];
          app.actions.selectDoc(selectionOf(next));
          return true;
        },
      }),
    [app, setPart],
  );
  const treeFind = useMemo<FindTargetControl>(() => {
    const narrowNow = () => renderer.width < NARROW_BELOW;
    return {
      canFind: () => !narrowNow() && pageFind.current?.canFind() === true,
      openFind: () => {
        if (narrowNow() || pageFind.current?.canFind() !== true) return false;
        setEntry(undefined);
        setPart("page");
        return pageFind.current.openFind();
      },
    };
  }, [renderer, setPart]);
  const selectedPageBody =
    page.selected?.kind === "page" ? project.bodies.get(page.selected.id)?.body : undefined;
  const pageCanFind = !narrow && selectedPageBody !== undefined && selectedPageBody !== null;
  useControl(DOCS_PAGES, box, control);
  useControl(DOCS_FILTERS, box, filter);
  useControl(FIND_TARGETS, treeBox, treeFind);
  useCommandLayer(DOCS_TREE_LAYER, { target: treeBox, within: true, active });
  useCommandLayer(READER_FIND_OPEN_LAYER, { target: treeBox, within: true, active });
  useCommandLayer(DOCS_FILTER_LAYER, { target: filterBox, within: true, active });
  useAvailabilityReport(`${narrow} ${shownPart} ${pageCanFind}`);

  const { openThreadCounts } = project;
  const { query, view } = page;
  const all = project;
  const { folders, pages } = docsView(all, view);
  const filtering = isFiltering(query);
  // While a filter is on, every folder it shows is open.
  const closed = filtering ? NONE_CLOSED : page.closed;
  // The tree hides what a closed folder holds itself, so it is given every row the filter keeps.
  const rows = useMemo(
    () =>
      shownDocRowsWithCounts(
        { folders: all.folders, pages: all.pages },
        { view, query, closed: NONE_CLOSED },
        openThreadCounts,
      ),
    [all.folders, all.pages, openThreadCounts, view, query],
  );
  const nodes = useMemo(
    () => rows.map((row) => nodeOf(row, icons, closed, changedPages, view === "archived")),
    [rows, icons, closed, changedPages, view],
  );
  const open = useMemo(
    () =>
      new Set<RowKey>(
        folders
          .filter((folder) => !closed.has(folder.id))
          .map((folder) => rowKey({ kind: "folder", id: folder.id })),
      ),
    [folders, closed],
  );
  const matched = filtering
    ? (docMatches({ folders, pages }, query)?.pages.size ?? 0)
    : pages.length;
  const noMatch = filtering && rows.length === 0 && folders.length + pages.length > 0;
  const createHint = useCreateHint();
  const hint = view === "archived" ? ARCHIVED_HINT : createHint;

  const treeWidth = treeWidthFor(width);
  // The outer shell adds a 1-cell gutter on each side.
  const shownTreeWidth = narrow ? Math.max(0, width - 2) : treeWidth;

  const tree = (
    <Tree
      title="Pages"
      nodes={nodes}
      open={open}
      maxLines={2}
      widthHint={shownTreeWidth}
      onOpenChange={(key, isOpen) => {
        const row = selectionOfKey(key);
        if (row?.kind === "folder") app.actions.setFolderOpen(row.id, isOpen);
      }}
      // While a filter is on, every folder it shows stays open.
      keepOpen={filtering}
      cursor={page.selected === null ? undefined : rowKey(page.selected)}
      onCursorChange={(key) => app.actions.selectDoc(selectionOfKey(key))}
      empty={noMatch ? NO_MATCH_SHORT : hint.short}
      focused={isTop && shownPart === "tree"}
      onFocusRequest={() => setPart("tree")}
      active={active}
    />
  );

  return (
    <box ref={box} flexDirection="column" flexGrow={1} flexBasis={0}>
      <FilterBar
        fieldBox={filterBox}
        value={query}
        onChange={(text) => app.actions.filterDocs(text)}
        placeholder="/ path"
        count={filterCount(matched, pages.length, ["page", "pages"])}
        focused={isTop && shownPart === "filter"}
        onFocusRequest={() => setPart("filter")}
        onSubmit={() => setPart("tree")}
        active={active}
      />
      <box flexDirection="row" flexGrow={1} flexBasis={0}>
        {/* Raised, so a cut name shown in full under the mouse draws over the page beside it. */}
        <box
          ref={treeBox}
          flexDirection="column"
          flexShrink={0}
          zIndex={1}
          {...(narrow ? { flexGrow: 1, flexBasis: 0 } : { width: treeWidth })}
        >
          {tree}
        </box>
        {narrow ? null : (
          <box flexDirection="column" flexGrow={1} flexBasis={0}>
            <Beside
              app={app}
              project={project}
              selected={page.selected}
              view={view}
              hint={hint}
              noMatch={noMatch}
              availableWidth={Math.max(0, width - treeWidth)}
              changedThreadComments={changedThreadComments}
              onTop={isTop}
              focused={pageFocused}
              entry={entry}
              findHandle={pageFind}
              onFocusRequest={() => {
                setEntry(undefined);
                setPart("page");
              }}
              active={active}
            />
          </box>
        )}
      </box>
    </box>
  );
}

/** What shows beside the tree: the selected page, what a selected folder holds, or how to start. */
function Beside(props: {
  app: AppStore;
  project: ProjectState;
  selected: DocSelection | null;
  view: DocsView;
  hint: ReturnType<typeof useCreateHint>;
  /** The filter shows no row of a project that has some. */
  noMatch: boolean;
  availableWidth: number;
  changedThreadComments: ReadonlySet<number>;
  onTop: boolean;
  focused: boolean;
  entry: Step | undefined;
  findHandle: Ref<FindTargetControl>;
  onFocusRequest: () => void;
  active: ReactiveMatcher;
}) {
  const {
    app,
    project,
    selected,
    view,
    hint,
    noMatch,
    availableWidth,
    changedThreadComments,
    onTop,
    entry,
    findHandle,
    ...focus
  } = props;
  const colours = useColours();
  if (selected?.kind === "page") {
    const shown = pageOf(project, selected.id);
    if (shown !== undefined) {
      return (
        <PageView
          key={shown.id}
          app={app}
          project={project}
          page={shown}
          availableWidth={availableWidth}
          changedThreadComments={changedThreadComments}
          entry={entry}
          onTop={onTop}
          findHandle={findHandle}
          {...focus}
        />
      );
    }
  }
  const folder = selected?.kind === "folder" ? folderOf(project, selected.id) : undefined;
  if (folder !== undefined) {
    const shown = docsView(project, view);
    const row = docRows(shown).find(
      (each) => each.kind === "folder" && each.folder.id === folder.id,
    );
    const empty = row?.kind !== "folder" || row.folderCount + row.pageCount === 0;
    // An empty folder's own line says how to make a page, so the project's hint would repeat it.
    const text = empty
      ? hint.folder
      : `${count(row.folderCount, "folder")} and ${count(row.pageCount, "page")}${
          view === "live" && shown.pages.length === 0 ? `\n\n${hint.long}` : ""
        }`;
    return (
      <ScrollText
        key={`folder ${folder.id}`}
        title={folder.name}
        text={text}
        fg={colours.mutedText}
        {...focus}
      />
    );
  }
  return (
    <ScrollText
      key="none"
      title="Docs"
      text={noMatch ? NO_MATCH : hint.long}
      fg={colours.mutedText}
      {...focus}
    />
  );
}
