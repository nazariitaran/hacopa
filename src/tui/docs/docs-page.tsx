import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer } from "@opentui/react";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { DocSelection, DocTreeRow } from "../../core/doc-tree.ts";
import type { Icons } from "../../core/icons.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useKeyHint } from "../commands/key-hint.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import {
  type DocsPageState,
  docRows,
  docRowsWithCounts,
  folderOf,
  pageOf,
  rowKey,
} from "../state/docs.ts";
import { useColours, useIcons } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl } from "../widgets/controls.ts";
import { MAX_READER_WIDTH } from "../widgets/markdown/reader-model.ts";
import type { RowKey } from "../widgets/rows.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { ScrollText } from "../widgets/scroll-text.tsx";
import { Tree, type TreeNode } from "../widgets/tree.tsx";
import { DOCS_PAGES, type DocsPageControl } from "./commands.ts";
import { count } from "./doc-actions.ts";
import { PageView } from "./page-view.tsx";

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

type Part = "tree" | "page";

interface DocNode extends TreeNode {
  readonly key: string;
}

function threadBadge(openCount: number): string {
  return `(${openCount})`;
}

function nodeOf(
  row: DocTreeRow,
  icons: Icons,
  closed: ReadonlySet<number>,
  changedPages: ReadonlySet<number>,
): DocNode {
  if (row.kind === "folder") {
    const isClosed = closed.has(row.folder.id);
    return {
      key: rowKey({ kind: "folder", id: row.folder.id }),
      depth: row.depth,
      icon: isClosed ? icons.folder : icons.folderOpen,
      iconColour: "iconFolder",
      label: row.folder.name,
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
  // Key handlers read the part here, set in the same call as the React state, so two keys with no
  // frame between them each see the one before.
  const partNow = useRef<Part>("tree");
  const setPart = useCallback((next: Part) => {
    partNow.current = next;
    setShownPart(next);
  }, []);
  const shownPart: Part = narrow ? "tree" : part;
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
  useControl(DOCS_PAGES, box, control);
  useAvailabilityReport(`${narrow} ${shownPart}`);

  const { folders, pages, openThreadCounts } = project;
  const { closed } = page;
  const rows = useMemo(
    () => docRowsWithCounts({ folders, pages }, openThreadCounts),
    [folders, pages, openThreadCounts],
  );
  const nodes = useMemo(
    () => rows.map((row) => nodeOf(row, icons, closed, changedPages)),
    [rows, icons, closed, changedPages],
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
  const hint = useCreateHint();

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
      cursor={page.selected === null ? undefined : rowKey(page.selected)}
      onCursorChange={(key) => app.actions.selectDoc(selectionOfKey(key))}
      empty={hint.short}
      focused={isTop && shownPart === "tree"}
      onFocusRequest={() => setPart("tree")}
      active={active}
    />
  );

  return (
    <box ref={box} flexDirection="row" flexGrow={1} flexBasis={0}>
      {/* Raised, so a cut name shown in full under the mouse draws over the page beside it. */}
      <box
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
            hint={hint}
            availableWidth={Math.max(0, width - treeWidth)}
            changedThreadComments={changedThreadComments}
            focused={pageFocused}
            entry={entry}
            onFocusRequest={() => {
              setEntry(undefined);
              setPart("page");
            }}
            active={active}
          />
        </box>
      )}
    </box>
  );
}

/** What shows beside the tree: the selected page, what a selected folder holds, or how to start. */
function Beside(props: {
  app: AppStore;
  project: ProjectState;
  selected: DocSelection | null;
  hint: ReturnType<typeof useCreateHint>;
  availableWidth: number;
  changedThreadComments: ReadonlySet<number>;
  focused: boolean;
  entry: Step | undefined;
  onFocusRequest: () => void;
  active: ReactiveMatcher;
}) {
  const { app, project, selected, hint, availableWidth, changedThreadComments, entry, ...focus } =
    props;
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
          {...focus}
        />
      );
    }
  }
  const folder = selected?.kind === "folder" ? folderOf(project, selected.id) : undefined;
  if (folder !== undefined) {
    const row = docRows(project).find(
      (each) => each.kind === "folder" && each.folder.id === folder.id,
    );
    const empty = row?.kind !== "folder" || row.folderCount + row.pageCount === 0;
    // An empty folder's own line says how to make a page, so the project's hint would repeat it.
    const text = empty
      ? hint.folder
      : `${count(row.folderCount, "folder")} and ${count(row.pageCount, "page")}${
          project.pages.length === 0 ? `\n\n${hint.long}` : ""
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
  return <ScrollText key="none" title="Docs" text={hint.long} fg={colours.mutedText} {...focus} />;
}
