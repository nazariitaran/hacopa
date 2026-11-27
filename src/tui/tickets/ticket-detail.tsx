import type { BoxRenderable } from "@opentui/core";
import type { ReactiveMatcher } from "@opentui/keymap";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { STATUS_ICONS } from "../../core/icons.ts";
import { localDateTime } from "../../core/local-time.ts";
import { pageCheckProject } from "../../core/markdown/page-check.ts";
import type { ParsedPage } from "../../core/markdown/segments.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { useAvailabilityReport } from "../commands/availability.ts";
import { useAppState, useAppStore } from "../shell/app-slot.tsx";
import { confirm } from "../shell/dialogs.tsx";
import { useScreen } from "../shell/screen-place.tsx";
import { useUnsavedWork } from "../shell/unsaved-work.ts";
import type { AppStore, ProjectState } from "../state/app-state.ts";
import { problemsOf } from "../state/doc-editor.ts";
import { rankPositions } from "../state/tickets.ts";
import { useColours, useIcons } from "../theme.tsx";
import type { Step } from "../widgets/commands.ts";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { List } from "../widgets/list.tsx";
import { Reader } from "../widgets/markdown/reader.tsx";
import { Line, Span, Text } from "../widgets/text.tsx";
import { openTicket } from "./commands.ts";
import { useDescriptionData } from "./description-data.ts";
import { TICKET_DETAILS, type TicketDetailControl } from "./detail-commands.ts";
import { TicketComments } from "./ticket-comments.tsx";

/** The most dependency/blocks rows shown at once; the lists scroll past them. */
const DEPENDENCY_ROWS = 6;
/** The width of the labels in the header block. */
const LABEL = 10;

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

/** One row of the "Depends on" or "Blocks" list: the ticket, or only its id when not held. */
interface Dependency {
  readonly id: number;
  readonly ticket: TicketRecord | undefined;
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
  const { statuses, milestones, plans, pages, tickets } = project;
  const colours = useColours();
  const icons = useIcons();
  const page = useRef<BoxRenderable | null>(null);
  const [pageHeight, setPageHeight] = useState<number | undefined>(undefined);
  const [headerHeight, setHeaderHeight] = useState(7);
  const onPageSize = useCallback(function (this: BoxRenderable) {
    if (this.height > 0) setPageHeight((was) => (was === this.height ? was : this.height));
  }, []);
  const onHeaderSize = useCallback(function (this: BoxRenderable) {
    if (this.height > 0) setHeaderHeight((was) => (was === this.height ? was : this.height));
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
  const check = useMemo(
    () => pageCheckProject({ statuses, milestones, plans, pages, tickets }),
    [statuses, milestones, plans, pages, tickets],
  );
  const findProblems = useCallback((parsed: ParsedPage) => problemsOf(parsed, check), [check]);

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
  const parts = focusableParts(dependencies.length, blocked.length, comments.length, composing);
  // A section that loses every row cannot hold focus, and does not take it back when one returns.
  if (!parts.includes(part)) setPart("description");
  const shownPart: Part = parts.includes(part) ? part : "description";
  const shownCursor = dependencies.some((row) => row.id === cursor) ? cursor : dependencies[0]?.id;
  const shownBlocksCursor = blocked.some((row) => row.id === blocksCursor)
    ? blocksCursor
    : blocked[0]?.id;
  const shownCommentCursor = comments.some((comment) => comment.id === commentCursor)
    ? commentCursor
    : comments[0]?.id;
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
      nextPart(step) {
        const available = focusableParts(
          latest.current.dependencies.length,
          latest.current.blocked.length,
          latest.current.comments.length,
          latest.current.composing,
        );
        if (available.length <= 1) return;
        const at = Math.max(0, available.indexOf(partNow.current));
        const next = available[(at + step + available.length) % available.length] ?? "description";
        setEntry(next === "description" ? step : undefined);
        setPart(next);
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
  useAvailabilityReport(`${parts.length > 1} ${openable} ${deletableComment} ${composing}`);
  const descriptionFocused = isTop && shownPart === "description";
  const composerFocused = isTop && composing && shownPart === "composer";
  // Once the description holds focus, a later return (as from a screen pushed over this one) keeps
  // its stop.
  useLayoutEffect(() => {
    if (descriptionFocused && entry !== undefined) setEntry(undefined);
  }, [descriptionFocused, entry]);

  const statusColour = colours[STATUS_TOKENS[ticket.category]];
  const label = (text: string) => <Span fg={colours.mutedText}>{text.padEnd(LABEL)}</Span>;
  const none = <Span fg={colours.mutedText}>None</Span>;

  // Fit Description, Depends on/Blocks and Comments within the measured page height so the
  // description and open composer stay visible on 80x24 and 80x27 without clipping.
  const bodyBudget = pageHeight === undefined ? 24 : Math.max(0, pageHeight - headerHeight);
  const composerAreaHeight = bodyBudget <= 16 ? 2 : 3;
  const composerMin = composerAreaHeight + 3;
  const descMin = 4;
  const baseCommentsMin =
    comments.length === 0
      ? composing
        ? composerMin
        : 3
      : composing
        ? composerMin
        : bodyBudget <= 14
          ? 3
          : 5;
  const maxDepRows = Math.max(
    1,
    Math.min(DEPENDENCY_ROWS, bodyBudget - descMin - baseCommentsMin - 2),
  );
  const depRows = Math.max(1, Math.min(Math.max(dependencies.length, blocked.length), maxDepRows));
  const remainingForComments = Math.max(baseCommentsMin, bodyBudget - (depRows + 2) - descMin);
  const commentsMinHeight =
    comments.length === 0
      ? baseCommentsMin
      : composing
        ? Math.min(composerMin + 3, remainingForComments)
        : Math.min(5, remainingForComments);

  return (
    <box ref={page} flexDirection="column" flexGrow={1} flexBasis={0} onSizeChange={onPageSize}>
      <box flexDirection="column" flexShrink={0} onSizeChange={onHeaderSize}>
        <Text bold>{`#${ticket.id} ${ticket.title}`}</Text>
        <Text>
          {label("Status")}
          <Span
            fg={statusColour}
          >{`${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`}</Span>
        </Text>
        <Text>
          {label("Milestone")}
          {ticket.milestone ?? none}
        </Text>
        <Text>
          {label("Tags")}
          {ticket.tags.length === 0 ? none : ticket.tags.join(", ")}
        </Text>
        <Text>
          {label("Assignee")}
          {ticket.assignee ?? none}
        </Text>
        <Text>
          {label("Created")}
          {localDateTime(ticket.created)}
        </Text>
        <Text>
          {label("Updated")}
          {localDateTime(ticket.updated)}
        </Text>
      </box>
      <Reader
        title="Description"
        minHeight={4}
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
      <box flexDirection="row" flexShrink={0} columnGap={1} height={depRows + 2}>
        <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
          <List
            title="Depends on"
            items={dependencies}
            itemKey={(row) => row.id}
            renderItem={(row) => <DependencyRow row={row} />}
            cursor={shownCursor}
            onCursorChange={(key) => setCursor(Number(key))}
            empty="None"
            focused={isTop && shownPart === "dependencies"}
            onFocusRequest={() => {
              if (latest.current.dependencies.length > 0) setPart("dependencies");
            }}
            active={active}
          />
        </box>
        <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
          <List
            title="Blocks"
            items={blocked}
            itemKey={(row) => row.id}
            renderItem={(row) => <DependencyRow row={row} />}
            cursor={shownBlocksCursor}
            onCursorChange={(key) => setBlocksCursor(Number(key))}
            empty="None"
            focused={isTop && shownPart === "blocks"}
            onFocusRequest={() => {
              if (latest.current.blocked.length > 0) setPart("blocks");
            }}
            active={active}
          />
        </box>
      </box>
      <TicketComments
        comments={comments}
        {...(props.changedCommentIds === undefined
          ? {}
          : { changedCommentIds: props.changedCommentIds })}
        cursor={shownCommentCursor}
        onCursorChange={setCommentCursor}
        focused={shownPart === "comments"}
        onFocusRequest={() => {
          if (latest.current.comments.length > 0) setPart("comments");
        }}
        composing={composing}
        composerFocused={composerFocused}
        composerAreaHeight={composerAreaHeight}
        commentsMinHeight={commentsMinHeight}
        onComposerFocusRequest={() => {
          if (latest.current.composing) setPart("composer");
        }}
        onComposerNextPart={(step) => control.nextPart(step)}
        draft={draft}
        onDraftChange={updateDraft}
        onSubmit={() => {
          void handleSubmitComment();
        }}
        onCancel={handleCancelComment}
        onDeleteRequest={() => {
          void handleDeleteComment();
        }}
        data={data}
        active={active}
        isTop={isTop}
      />
    </box>
  );
}

function DependencyRow({ row }: { row: Dependency }) {
  const colours = useColours();
  const icons = useIcons();
  const { ticket } = row;
  if (ticket === undefined) {
    return <Line grow fg={colours.mutedText}>{`#${row.id} unknown ticket`}</Line>;
  }
  const status = ` ${icons[STATUS_ICONS[ticket.category]]} ${ticket.status}`;
  return (
    <>
      <Line grow>{`#${ticket.id} ${ticket.title}`}</Line>
      <Line width={lineWidth(status)} shrink fg={colours[STATUS_TOKENS[ticket.category]]}>
        {status}
      </Line>
    </>
  );
}
