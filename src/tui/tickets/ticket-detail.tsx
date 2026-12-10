import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { TicketRecord } from "../../core/ticket.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import { hasUnread } from "../state/inbox.ts";
import { rankPositions } from "../state/tickets.ts";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { Reader } from "../widgets/markdown/reader.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { Text } from "../widgets/text.tsx";
import { openTicket } from "./commands.ts";
import { useDescriptionData, useDescriptionProblems } from "./description-data.ts";
import { TICKET_DETAILS, type TicketDetailControl } from "./detail-commands.ts";
import { railWidth, WIDE_TICKET_COLUMNS } from "./layout.ts";
import { CommentComposer, TicketComments } from "./ticket-comments.tsx";
import {
  blockedBy,
  type Dependency,
  LinkChips,
  LinkPreview,
  type Links,
  MetaLine,
  TicketRail,
} from "./ticket-facts.tsx";

/** The share of the rows beside the description that the comments take at most. */
const COMMENTS_SHARE = 0.45;

type Part = "description" | "dependencies" | "blocks" | "comments" | "composer";

function focusableParts(
  dependencyCount: number,
  blockedCount: number,
  commentCount: number,
  composing: boolean,
): readonly Part[] {
  return [
    "description",
    ...(dependencyCount > 0 ? (["dependencies"] as const) : []),
    ...(blockedCount > 0 ? (["blocks"] as const) : []),
    ...(commentCount > 0 ? (["comments"] as const) : []),
    ...(composing ? (["composer"] as const) : []),
  ];
}

function ticketOf(
  tickets: readonly TicketRecord[],
  id: number | undefined,
): TicketRecord | undefined {
  const at = id === undefined ? undefined : rankPositions(tickets).get(id);
  return at === undefined ? undefined : tickets[at];
}

/**
 * The detail of the ticket the screen names, from the app state, so a refresh shows its new
 * values. A detail whose ticket is gone is closed by the state.
 */
export function TicketDetail() {
  const app = useAppStore();
  const state = useAppState();
  const { screen, isTop, active } = useScreen();
  const project = state?.project ?? undefined;
  const ticket = project === undefined ? undefined : ticketOf(project.tickets, screen.ticketId);
  if (app === undefined || project === undefined || ticket === undefined) return null;
  return (
    <Detail
      app={app}
      ticket={ticket}
      project={project}
      {...(state?.refreshChanges.ticketComments === undefined
        ? {}
        : { changedCommentIds: state.refreshChanges.ticketComments })}
      isTop={isTop}
      active={active}
    />
  );
}

function Detail(props: {
  app: AppStore;
  ticket: TicketRecord;
  project: ProjectState;
  changedCommentIds?: ReadonlySet<number>;
  isTop: boolean;
  active: ReactiveMatcher;
}) {
  const { app, ticket, project, isTop, active } = props;
  const { tickets } = project;
  const page = useRef<BoxRenderable | null>(null);
  const screenSize = useScreenSize();
  const wide = screenSize.width >= WIDE_TICKET_COLUMNS;
  const [mainHeight, setMainHeight] = useState<number | undefined>(undefined);
  const onMainSize = useCallback(function (this: BoxRenderable) {
    if (this.height > 0) setMainHeight((was) => (was === this.height ? was : this.height));
  }, []);
  const [part, setShownPart] = useState<Part>("description");
  // Key handlers read the part here, set in the same call as the React state, so two keys with no
  // frame between them each see the one before.
  const partNow = useRef<Part>("description");
  const setPart = useCallback((next: Part) => {
    partNow.current = next;
    setShownPart(next);
  }, []);
  const [cursor, setCursor] = useState<number | undefined>(undefined);
  const [blocksCursor, setBlocksCursor] = useState<number | undefined>(undefined);
  const [commentCursor, setCommentCursor] = useState<number | undefined>(undefined);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState("");
  const draftNow = useRef("");
  const submittingRef = useRef(false);
  const updateDraft = useCallback((next: string) => {
    draftNow.current = next;
    setDraft(next);
  }, []);
  useUnsavedWork(() => draftNow.current.trim() !== "");
  // Where focus lands in the description when a key brings it there.
  const [entry, setEntry] = useState<Step | undefined>(undefined);
  const data = useDescriptionData(app, project);
  const findProblems = useDescriptionProblems(project);

  const dependencies: readonly Dependency[] = ticket.dependsOn.map((id) => ({
    id,
    ticket: ticketOf(tickets, id),
  }));
  const blocked: readonly Dependency[] = useMemo(
    () =>
      tickets
        .filter((each) => each.dependsOn.includes(ticket.id))
        .map((each) => ({ id: each.id, ticket: each })),
    [tickets, ticket.id],
  );
  const comments = project.ticketComments.get(ticket.id) ?? [];
  // The ticket's comments are on show, so the user has read the ones flagged for them.
  const unread =
    isTop &&
    project.ticketComments.has(ticket.id) &&
    hasUnread(project.inboxItems, { ticket: ticket.id });
  useEffect(() => {
    if (unread) app.actions.readInbox({ ticket: ticket.id });
  }, [app, unread, ticket.id]);
  const parts = focusableParts(dependencies.length, blocked.length, comments.length, composing);
  // A section that loses every row cannot hold focus, and does not take it back when one returns.
  if (!parts.includes(part)) setPart("description");
  const shownPart: Part = parts.includes(part) ? part : "description";
  const shownCursor = dependencies.some((row) => row.id === cursor) ? cursor : dependencies[0]?.id;
  const shownBlocksCursor = blocked.some((row) => row.id === blocksCursor)
    ? blocksCursor
    : blocked[0]?.id;
  // Until a comment is chosen the cursor is on the newest, which a refresh keeps following.
  const shownCommentCursor = comments.some((comment) => comment.id === commentCursor)
    ? commentCursor
    : comments.at(-1)?.id;
  const latest = useLatest({
    dependencies,
    cursor: shownCursor,
    blocked,
    blocksCursor: shownBlocksCursor,
    comments,
    commentCursor: shownCommentCursor,
    composing,
  });

  const handleSubmitComment = useCallback(async () => {
    if (submittingRef.current) return;
    const body = draftNow.current;
    if (body.trim() === "") {
      app.actions.showNotice("a comment body cannot be empty", "error");
      return;
    }
    submittingRef.current = true;
    try {
      const created = await app.actions.addTicketComment(ticket.id, body);
      if (created !== undefined) {
        updateDraft("");
        setComposing(false);
        setCommentCursor(created.id);
        setPart("comments");
      }
    } finally {
      submittingRef.current = false;
    }
  }, [app, ticket.id, setPart, updateDraft]);

  const handleCancelComment = useCallback(() => {
    updateDraft("");
    setComposing(false);
    if (partNow.current === "composer") setPart("description");
  }, [setPart, updateDraft]);

  const handleDeleteComment = useCallback(async () => {
    const { comments: list, commentCursor: at } = latest.current;
    const idx = list.findIndex((comment) => comment.id === at);
    const target = idx >= 0 ? list[idx] : undefined;
    if (target === undefined) return;
    const sure = await confirm(app, {
      title: "Delete comment",
      body: "Delete this comment?",
      confirmLabel: "Delete",
    });
    if (!sure) return;
    const deleted = await app.actions.deleteTicketComment(ticket.id, target.id);
    if (deleted !== undefined) {
      const remaining = app.getState().project?.ticketComments.get(ticket.id) ?? [];
      const next = remaining[Math.min(idx, remaining.length - 1)];
      setCommentCursor(next?.id);
      if (remaining.length === 0 && partNow.current === "comments") setPart("description");
    }
  }, [app, ticket.id, latest, setPart]);

  const control = useMemo<TicketDetailControl>(
    () => ({
      hasNextPart: () =>
        focusableParts(
          latest.current.dependencies.length,
          latest.current.blocked.length,
          latest.current.comments.length,
          latest.current.composing,
        ).length > 1,
      nextPart(step, wrap = true) {
        const available = focusableParts(
          latest.current.dependencies.length,
          latest.current.blocked.length,
          latest.current.comments.length,
          latest.current.composing,
        );
        if (available.length <= 1) return false;
        const at = Math.max(0, available.indexOf(partNow.current));
        const to = at + step;
        if (!wrap && (to < 0 || to >= available.length)) return false;
        const next = available[(to + available.length) % available.length] ?? "description";
        // An arrow that comes to the description scrolls it, rather than landing on a stop.
        setEntry(next === "description" && wrap ? step : undefined);
        setPart(next);
        return true;
      },
      dependencyToOpen() {
        const {
          dependencies: rows,
          cursor: at,
          blocked: waiting,
          blocksCursor: atBlock,
        } = latest.current;
        if (partNow.current === "dependencies") {
          return rows.find((each) => each.id === at)?.ticket?.id;
        }
        if (partNow.current === "blocks") {
          return waiting.find((each) => each.id === atBlock)?.ticket?.id;
        }
        return undefined;
      },
      open: (id) => openTicket(app, id),
      openCommentComposer() {
        if (!latest.current.composing) {
          updateDraft("");
          setComposing(true);
        }
        setPart("composer");
      },
      isComposing: () => latest.current.composing,
      cancelCommentComposer: handleCancelComment,
    }),
    [app, latest, setPart, updateDraft, handleCancelComment],
  );
  useControl(TICKET_DETAILS, page, control);
  const openable =
    shownPart === "dependencies"
      ? dependencies.find((each) => each.id === shownCursor)?.ticket?.id
      : shownPart === "blocks"
        ? blocked.find((each) => each.id === shownBlocksCursor)?.ticket?.id
        : undefined;
  const deletableComment = shownPart === "comments" && shownCommentCursor !== undefined;
  useAvailabilityReport(`${parts.length > 1} ${openable} ${deletableComment} ${composing} ${wide}`);
  const descriptionFocused = isTop && shownPart === "description";
  const composerFocused = isTop && composing && shownPart === "composer";
  // Once the description holds focus, a later return (as from a screen pushed over this one) keeps
  // its stop.
  useLayoutEffect(() => {
    if (descriptionFocused && entry !== undefined) setEntry(undefined);
  }, [descriptionFocused, entry]);

  const needs: Links = {
    rows: dependencies,
    cursor: shownCursor,
    onCursorChange: setCursor,
    focused: isTop && shownPart === "dependencies",
    onFocusRequest: () => {
      if (latest.current.dependencies.length > 0) setPart("dependencies");
    },
  };
  const blocks: Links = {
    rows: blocked,
    cursor: shownBlocksCursor,
    onCursorChange: setBlocksCursor,
    focused: isTop && shownPart === "blocks",
    onFocusRequest: () => {
      if (latest.current.blocked.length > 0) setPart("blocks");
    },
  };
  const chosenLinks = needs.focused ? needs : blocks.focused ? blocks : undefined;

  // The screen less the gutters, which is what the header block has.
  const width = screenSize.width - 2;
  const room = mainHeight ?? Math.max(0, screenSize.height - 8);
  // On a short screen the composer takes one row, so it, a comment and the description all show.
  const short = composing && room <= 11;
  const composerRows = short ? 1 : room <= 16 ? 2 : 3;
  // The composer's text area with its two borders, or its heading and the gap above it.
  const composerHeight = composing ? composerRows + 2 : 0;
  const commentsRows = Math.max(
    short ? 3 : 4,
    Math.floor((room - composerHeight) * COMMENTS_SHARE),
  );
  const frame = wide ? "rule" : "border";
  // By the screen's height, not the room measured, which these change.
  const chipRows = screenSize.height < 20 ? 1 : 2;
  const metaHidden = composing && screenSize.height <= 16;
  const railTight = screenSize.height < 19;

  return (
    <box ref={page} flexDirection="column" flexGrow={1} flexBasis={0}>
      <box flexDirection="column" flexShrink={0}>
        <Text bold>{`#${ticket.id} ${ticket.title}`}</Text>
        {wide ? (
          <box height={1} />
        ) : metaHidden ? null : (
          <MetaLine ticket={ticket} blocked={blockedBy(dependencies)} width={width} />
        )}
        {wide || dependencies.length === 0 ? null : (
          <LinkChips
            label="Depends on"
            links={needs}
            width={width}
            maxRows={chipRows}
            active={active}
          />
        )}
        {wide || blocked.length === 0 ? null : (
          <LinkChips
            label="Blocks"
            links={blocks}
            width={width}
            maxRows={chipRows}
            active={active}
          />
        )}
        {wide || chosenLinks === undefined ? null : <LinkPreview links={chosenLinks} />}
      </box>
      <box flexDirection="row" flexGrow={1} flexBasis={0} minHeight={0} overflow="hidden">
        {/* The reader keeps its place in the tree at every width, so a resize keeps its scroll. */}
        <box
          flexDirection="column"
          flexGrow={1}
          flexBasis={0}
          minWidth={0}
          onSizeChange={onMainSize}
        >
          <Reader
            title="Description"
            frame={frame}
            minHeight={wide || short ? 3 : 4}
            body={ticket.description}
            empty="No description"
            problems={findProblems}
            data={data}
            readOnly
            {...(entry === undefined ? {} : { entry })}
            focused={descriptionFocused}
            onFocusRequest={() => {
              setEntry(undefined);
              setPart("description");
            }}
            active={active}
          />
          {comments.length === 0 ? null : (
            <TicketComments
              frame={frame}
              maxHeight={commentsRows}
              comments={comments}
              {...(props.changedCommentIds === undefined
                ? {}
                : { changedCommentIds: props.changedCommentIds })}
              cursor={shownCommentCursor}
              onCursorChange={setCommentCursor}
              focused={isTop && shownPart === "comments"}
              onFocusRequest={() => {
                if (latest.current.comments.length > 0) setPart("comments");
              }}
              onDeleteRequest={() => {
                void handleDeleteComment();
              }}
              data={data}
              active={active}
            />
          )}
          {composing ? (
            <CommentComposer
              frame={frame}
              height={composerRows}
              draft={draft}
              onDraftChange={updateDraft}
              onSubmit={() => {
                void handleSubmitComment();
              }}
              onCancel={handleCancelComment}
              onNextPart={(step, wrap) => control.nextPart(step, wrap)}
              focused={composerFocused}
              onFocusRequest={() => {
                if (latest.current.composing) setPart("composer");
              }}
              active={active}
            />
          ) : null}
        </box>
        {wide ? (
          <TicketRail
            ticket={ticket}
            needs={needs}
            blocks={blocks}
            width={railWidth(screenSize.width)}
            tight={railTight}
            active={active}
          />
        ) : null}
      </box>
    </box>
  );
}
