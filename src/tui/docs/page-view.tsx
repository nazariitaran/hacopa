import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useRenderer } from "@opentui/react";
import {
  type Ref,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  comparePageThreads,
  type PageThread,
  type PageThreadAnchor,
} from "../../core/entities/comment.ts";
import type { PageSummary } from "../../core/entities/page.ts";
import { pageCheckProject } from "../../core/markdown/page-check.ts";
import type { ParsedPage } from "../../core/markdown/segments.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { noFieldFocused, useCommandLayer } from "../commands/layers.tsx";
import { confirm } from "../shell/dialogs.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore, PageBody, ProjectState } from "../state/app-state.ts";
import { problemsOf } from "../state/doc-editor.ts";
import { hasUnread } from "../state/inbox.ts";
import { useDescriptionData } from "../tickets/description-data.ts";
import type { Step } from "../widgets/commands.ts";
import { type FocusProps, useControl, useLatest } from "../widgets/controls.ts";
import {
  FIND_TARGETS,
  type FindTargetControl,
  READER_FIND_OPEN_LAYER,
} from "../widgets/markdown/commands.ts";
import { Reader } from "../widgets/markdown/reader.tsx";
import type { RevealThreadRequest } from "../widgets/markdown/reader-model.ts";
import { useScreenSize } from "../widgets/screen-size.ts";
import { usePageData } from "./reader-data.ts";
import { PAGE_THREADS, PAGE_THREADS_LAYER, type PageThreadsControl } from "./thread-commands.ts";
import { type ThreadComposerMode, ThreadPanel } from "./thread-panel.tsx";

/** Minimum available width of `PageView` for placing the thread panel beside the reader. */
export const THREAD_PANEL_SIDE_MIN_WIDTH = 80;
/** The side panel's share of the width, kept between its narrowest and widest. */
const SIDE_PANEL_SHARE = 0.38;
const SIDE_PANEL_NARROWEST = 30;
const SIDE_PANEL_WIDEST = 42;

type SubFocus = "reader" | "panel";

function combineMatchers(a: ReactiveMatcher, b: ReactiveMatcher | undefined): ReactiveMatcher {
  if (b === undefined) return a;
  return {
    get: () => a.get() && b.get(),
    subscribe(onChange) {
      const offA = a.subscribe(onChange);
      const offB = b.subscribe(onChange);
      return () => {
        offA();
        offB();
      };
    },
  };
}

/**
 * A page's body in the reader, under its name, paired with its responsive comment thread panel.
 * Until the body has been read the reader is blank; each page gets a view of its own (`key`), so
 * it opens scrolled to the top with clean thread state.
 */
export function PageView(
  props: FocusProps & {
    readonly app: AppStore;
    readonly project: ProjectState;
    readonly page: PageSummary;
    /** Where focus lands in the reader when it takes it, as the reader's `entry`. */
    readonly entry?: Step | undefined;
    /** Optional thread to open and reveal as soon as the page's threads load. */
    readonly initialThreadId?: number | undefined;
    /** True when `PageView` is the only part on its screen (as on `DocScreen`), so `tab` wraps. */
    readonly standalone?: boolean | undefined;
    /** Available width in columns for choosing side-by-side vs stacked thread panel layout. */
    readonly availableWidth?: number | undefined;
    /** Page thread comment ids added on the last manual refresh. */
    readonly changedThreadComments?: ReadonlySet<number> | undefined;
    /** True while its screen is on top, so the user sees it; only then does a thread read its items. */
    readonly onTop: boolean;
    /** Exposes find controls so `DocsPage` can open find from the Docs tree. */
    readonly findHandle?: Ref<FindTargetControl> | undefined;
  },
) {
  const {
    app,
    project,
    page,
    entry,
    initialThreadId,
    standalone = false,
    availableWidth: givenWidth,
    changedThreadComments,
    onTop,
    focused = false,
    onFocusRequest,
    active,
  } = props;
  const { statuses, milestones, plans, pages, tickets } = project;
  const { width: terminalWidth } = useScreenSize();
  const renderer = useRenderer();
  const container = useRef<BoxRenderable | null>(null);
  const readerFind = useRef<FindTargetControl | null>(null);

  const body: PageBody | undefined = project.bodies.get(page.id);
  const threadsLoaded = project.pageThreads.has(page.id);
  const rawThreads: readonly PageThread[] | undefined = project.pageThreads.get(page.id);
  const sortedThreads = useMemo(
    () => (rawThreads === undefined ? [] : [...rawThreads].sort(comparePageThreads)),
    [rawThreads],
  );

  const [activeThreadId, setShownActiveThreadId] = useState<number | null>(initialThreadId ?? null);
  const activeIdNow = useRef<number | null>(initialThreadId ?? null);
  const setActiveThreadId = useCallback((next: number | null) => {
    activeIdNow.current = next;
    setShownActiveThreadId(next);
  }, []);
  const revealSeq = useRef(initialThreadId === undefined ? 0 : 1);
  const [revealThread, setRevealThread] = useState<RevealThreadRequest | null>(
    initialThreadId === undefined ? null : { id: initialThreadId, seq: 1 },
  );
  const [composer, setComposer] = useState<ThreadComposerMode | null>(null);
  const [draft, setDraft] = useState("");
  const draftNow = useRef("");
  const submittingRef = useRef(false);
  const togglingRef = useRef(false);
  const [replyEndSeq, setReplyEndSeq] = useState(0);
  const [subFocus, setShownSubFocus] = useState<SubFocus>("reader");
  const subFocusNow = useRef<SubFocus>("reader");
  const setSubFocus = useCallback((next: SubFocus) => {
    subFocusNow.current = next;
    setShownSubFocus(next);
  }, []);

  const updateDraft = useCallback((next: string) => {
    draftNow.current = next;
    setDraft(next);
  }, []);
  useUnsavedWork(() => draftNow.current.trim() !== "");

  // Once the page's threads have loaded, drop an active thread id that no longer exists.
  const activeIndex =
    activeThreadId === null
      ? -1
      : sortedThreads.findIndex((thread) => thread.id === activeThreadId);
  const activeThread = activeIndex >= 0 ? sortedThreads[activeIndex] : undefined;
  if (threadsLoaded && activeThreadId !== null && activeThread === undefined) {
    setActiveThreadId(null);
    if (composer?.kind === "reply") {
      setComposer(null);
      updateDraft("");
    }
    if (subFocus === "panel") setSubFocus("reader");
  }

  const panelOpen = activeThread !== undefined || composer !== null;
  // The thread is on show in the panel, so the user has read the comments flagged for them.
  const shownThread = activeThread?.id;
  const unread =
    onTop && shownThread !== undefined && hasUnread(project.inboxItems, { thread: shownThread });
  useEffect(() => {
    if (unread && shownThread !== undefined) app.actions.readInbox({ thread: shownThread });
  }, [app, unread, shownThread]);
  if (!panelOpen && subFocus === "panel") setSubFocus("reader");

  // A key that brings focus into the page lands on its first part, or on its last with `shift`.
  const seenEntry = useRef(entry);
  if (entry !== seenEntry.current) {
    seenEntry.current = entry;
    if (entry !== undefined) {
      const part: SubFocus = entry < 0 && panelOpen ? "panel" : "reader";
      if (part !== subFocus) setSubFocus(part);
    }
  }

  // Disable `field:page-threads` while any text editor (inline composer or reader's find box) has
  // focus so typed letters reach the input instead of triggering thread commands.
  const composing = composer !== null;
  const composingRef = useRef(composing);
  const composingListeners = useRef(new Set<() => void>());
  useLayoutEffect(() => {
    if (composingRef.current === composing) return;
    composingRef.current = composing;
    for (const listener of [...composingListeners.current]) listener();
  }, [composing]);

  const notComposing = useMemo<ReactiveMatcher>(
    () => ({
      get: () => !composingRef.current,
      subscribe(onChange) {
        composingListeners.current.add(onChange);
        return () => composingListeners.current.delete(onChange);
      },
    }),
    [],
  );
  const notEditing = useMemo(() => noFieldFocused(renderer), [renderer]);
  const threadsActive = useMemo(
    () => combineMatchers(combineMatchers(notComposing, notEditing), active),
    [notComposing, notEditing, active],
  );

  const data = usePageData(app, project, page.id);
  const commentData = useDescriptionData(app, project);
  const check = useMemo(
    () => pageCheckProject({ statuses, milestones, plans, pages, tickets }),
    [statuses, milestones, plans, pages, tickets],
  );
  const findProblems = useCallback((parsed: ParsedPage) => problemsOf(parsed, check), [check]);

  const activateAndReveal = useCallback(
    (threadId: number) => {
      revealSeq.current += 1;
      setActiveThreadId(threadId);
      setRevealThread({ id: threadId, seq: revealSeq.current });
    },
    [setActiveThreadId],
  );

  const latest = useLatest({ composer, standalone });

  // Key handlers read the threads the state holds as they run, never those of the last render.
  const threadsNow = useCallback(
    (): readonly PageThread[] =>
      [...(app.getState().project?.pageThreads.get(page.id) ?? [])].sort(comparePageThreads),
    [app, page.id],
  );
  const activeNow = useCallback((): PageThread | undefined => {
    const id = activeIdNow.current;
    if (id === null) return undefined;
    return app
      .getState()
      .project?.pageThreads.get(page.id)
      ?.find((thread) => thread.id === id);
  }, [app, page.id]);

  const archivedNow = useCallback(
    () => app.getState().project?.pages.find((each) => each.id === page.id)?.archived === true,
    [app, page.id],
  );

  const handleComment = useCallback(
    (anchors: readonly PageThreadAnchor[]) => {
      if (anchors.length === 0) return;
      updateDraft("");
      setComposer({ kind: "new", anchors });
      onFocusRequest?.();
    },
    [updateDraft, onFocusRequest],
  );

  const handleNotice = useCallback(
    (message: string) => {
      app.actions.showNotice(message, "info");
    },
    [app],
  );

  const handleSubmit = useCallback(async () => {
    if (submittingRef.current) return;
    const mode = latest.current.composer;
    if (mode === null) return;
    const text = draftNow.current;
    if (text.trim() === "") {
      app.actions.showNotice("a comment body cannot be empty", "error");
      return;
    }
    submittingRef.current = true;
    try {
      if (mode.kind === "new") {
        const created = await app.actions.createPageThread(page.id, mode.anchors, text);
        if (created !== undefined) {
          updateDraft("");
          setComposer(null);
          activateAndReveal(created.id);
          setSubFocus("reader");
        }
      } else {
        const updated = await app.actions.replyToPageThread(mode.threadId, text);
        if (updated !== undefined) {
          updateDraft("");
          setComposer(null);
          setActiveThreadId(updated.id);
          setReplyEndSeq((seq) => seq + 1);
        }
      }
    } finally {
      submittingRef.current = false;
    }
  }, [app, page.id, latest, updateDraft, activateAndReveal, setActiveThreadId, setSubFocus]);

  const handleCancel = useCallback(() => {
    updateDraft("");
    setComposer(null);
  }, [updateDraft]);

  const handleDeleteActive = useCallback(async () => {
    const target = activeNow();
    if (target === undefined) return;
    const sure = await confirm(app, {
      title: "Delete thread",
      body: "Delete this comment thread?",
      confirmLabel: "Delete",
    });
    if (!sure) return;
    // Read fresh state after awaiting confirmation.
    const currentThreads = app.getState().project?.pageThreads.get(page.id) ?? [];
    if (!currentThreads.some((each) => each.id === target.id)) return;
    const deleted = await app.actions.deletePageThread(target.id);
    if (deleted !== undefined) {
      setActiveThreadId(null);
      setComposer(null);
      updateDraft("");
      setSubFocus("reader");
    }
  }, [app, page.id, activeNow, setActiveThreadId, setSubFocus, updateDraft]);

  const handleToggleResolved = useCallback(async () => {
    if (togglingRef.current) return;
    const target = activeNow();
    if (target === undefined) return;
    togglingRef.current = true;
    try {
      if (target.resolved) {
        await app.actions.reopenPageThread(target.id);
      } else {
        await app.actions.resolvePageThread(target.id);
      }
    } finally {
      togglingRef.current = false;
    }
  }, [app, activeNow]);

  const sideBySide = (givenWidth ?? terminalWidth) >= THREAD_PANEL_SIDE_MIN_WIDTH;
  const layoutNow = useLatest({ sideBySide });
  const control = useMemo<PageThreadsControl>(
    () => ({
      hasThreads: () => (app.getState().project?.pageThreads.get(page.id)?.length ?? 0) > 0,
      hasActiveThread: () => activeNow() !== undefined,
      canWrite: () => !archivedNow(),
      walkThread(step) {
        const list = threadsNow();
        if (list.length === 0) return false;
        const at = list.findIndex((thread) => thread.id === activeIdNow.current);
        let nextIndex: number;
        if (at < 0) nextIndex = step > 0 ? 0 : list.length - 1;
        else nextIndex = (at + step + list.length) % list.length;
        const next = list[nextIndex];
        if (next === undefined) return false;
        activateAndReveal(next.id);
        return true;
      },
      openReplyComposer() {
        const target = activeNow();
        if (target === undefined || archivedNow()) return false;
        updateDraft("");
        setComposer({ kind: "reply", threadId: target.id });
        return true;
      },
      toggleResolved() {
        if (activeNow() === undefined || archivedNow()) return false;
        void handleToggleResolved();
        return true;
      },
      deleteActiveThread() {
        if (activeNow() === undefined || archivedNow()) return false;
        void handleDeleteActive();
        return true;
      },
      closeActiveThread() {
        if (activeNow() === undefined) return false;
        setActiveThreadId(null);
        setSubFocus("reader");
        return true;
      },
      canSwitchPart(step) {
        if (activeNow() === undefined) return false;
        if (latest.current.standalone) return true;
        return step > 0 ? subFocusNow.current === "reader" : subFocusNow.current === "panel";
      },
      switchPart(step) {
        if (activeNow() === undefined) return false;
        if (subFocusNow.current === "reader") {
          if (step > 0 || latest.current.standalone) {
            setSubFocus("panel");
            return true;
          }
          return false;
        }
        if (step < 0 || latest.current.standalone) {
          setSubFocus("reader");
          return true;
        }
        return false;
      },
      canSide(step, axis) {
        if (activeNow() === undefined) return false;
        if ((axis === "row") !== layoutNow.current.sideBySide) return false;
        return subFocusNow.current !== (step > 0 ? "panel" : "reader");
      },
      side(step, axis) {
        if (!this.canSide(step, axis)) return false;
        setSubFocus(step > 0 ? "panel" : "reader");
        return true;
      },
    }),
    [
      app,
      page.id,
      latest,
      threadsNow,
      activeNow,
      archivedNow,
      activateAndReveal,
      updateDraft,
      handleToggleResolved,
      handleDeleteActive,
      setActiveThreadId,
      setSubFocus,
      layoutNow,
    ],
  );
  const findDelegate = useMemo<FindTargetControl>(
    () => ({
      canFind: () => !composingRef.current && readerFind.current?.canFind() === true,
      openFind: () => {
        if (composingRef.current || readerFind.current?.canFind() !== true) return false;
        setSubFocus("reader");
        onFocusRequest?.();
        return readerFind.current.openFind();
      },
    }),
    [setSubFocus, onFocusRequest],
  );
  useImperativeHandle(props.findHandle, () => findDelegate, [findDelegate]);
  useControl(FIND_TARGETS, container, findDelegate);
  useControl(PAGE_THREADS, container, control);
  useCommandLayer(PAGE_THREADS_LAYER, { target: container, within: true, active: threadsActive });
  useCommandLayer(READER_FIND_OPEN_LAYER, {
    target: container,
    within: true,
    active: threadsActive,
  });
  useAvailabilityReport(
    `${sortedThreads.length} ${activeThread?.id ?? "none"} ${composing} ${subFocus}`,
  );

  const availableWidth = givenWidth ?? terminalWidth;
  const sideWidth = Math.min(
    SIDE_PANEL_WIDEST,
    Math.max(SIDE_PANEL_NARROWEST, Math.floor(availableWidth * SIDE_PANEL_SHARE)),
  );

  const readerFocused = focused && !composing && subFocus === "reader";
  const panelFocused = focused && !composing && subFocus === "panel";

  return (
    <box
      ref={container}
      flexDirection={panelOpen && sideBySide ? "row" : "column"}
      flexGrow={1}
      flexBasis={0}
      minHeight={0}
      minWidth={0}
    >
      <box
        flexDirection="column"
        flexGrow={1}
        flexBasis={0}
        minHeight={panelOpen && !sideBySide ? 6 : 0}
        minWidth={0}
      >
        <Reader
          key={page.id}
          findHandle={readerFind}
          title={page.archived ? `${page.name} (archived)` : page.name}
          readOnly={page.archived}
          body={body === undefined ? undefined : body.body}
          problems={findProblems}
          data={data}
          threads={sortedThreads}
          activeThreadId={activeThread?.id ?? null}
          revealThreadId={revealThread}
          onActivateThread={(id) => {
            setActiveThreadId(id);
            onFocusRequest?.();
          }}
          onComment={page.archived ? undefined : handleComment}
          onNotice={handleNotice}
          {...(entry === undefined ? {} : { entry })}
          focused={readerFocused}
          onFocusRequest={() => {
            if (!composingRef.current) setSubFocus("reader");
            onFocusRequest?.();
          }}
          {...(active === undefined ? {} : { active })}
        />
      </box>
      {panelOpen ? (
        <box
          flexDirection="column"
          {...(sideBySide
            ? { width: sideWidth, flexShrink: 0 }
            : { flexGrow: 1, flexBasis: 0, minHeight: 8 })}
        >
          <ThreadPanel
            thread={activeThread}
            threadIndex={activeIndex + 1}
            totalThreads={sortedThreads.length}
            {...(changedThreadComments === undefined
              ? {}
              : { changedCommentIds: changedThreadComments })}
            composer={composer}
            draft={draft}
            onDraftChange={updateDraft}
            onSubmit={() => {
              void handleSubmit();
            }}
            onCancel={handleCancel}
            focused={panelFocused}
            onFocusRequest={() => {
              if (!composingRef.current) setSubFocus("panel");
              onFocusRequest?.();
            }}
            data={commentData}
            scrollEndSeq={replyEndSeq}
            isTop={focused}
            {...(active === undefined ? {} : { active })}
          />
        </box>
      ) : null}
    </box>
  );
}
