import type { BoxRenderable, MouseEvent, ScrollBarRenderable } from "@opentui/core";
import { type ReactNode, useCallback, useMemo, useReducer, useRef, useState } from "react";
import type { TicketRecord } from "../../core/entities/ticket.ts";
import { STATUS_ICONS } from "../../core/icons.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { cursorTicket, type StatusGroup, viewTickets } from "../state/tickets.ts";
import { useColours, useIcons } from "../theme.tsx";
import { ChangedMark } from "../widgets/changed-mark.tsx";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { given } from "../widgets/given.ts";
import type { KitBoxRenderable } from "../widgets/renderables.ts";
import { nextIndex, ScrollBar } from "../widgets/rows.tsx";
import { useScreenSize } from "../widgets/screen-size.ts";
import { Line } from "../widgets/text.tsx";
import { BOARD_LAYER, BOARDS, type BoardControl } from "./board-commands.ts";
import {
  type BoardColumns,
  boardColumns,
  CARD_HEIGHT,
  COLUMN_GAP,
  cardAtLine,
  cardHeight,
  cardInnerWidth,
  cardLine,
  cardRoom,
  cardsFrom,
  clampFirst,
  clampTop,
  clampTops,
  columnsShown,
  columnTitleWidth,
  initialBoardCursor,
  linesThrough,
  overflows,
  pageUpFrom,
  reveal,
  revealCard,
  SIDE_MARK,
  wrapCardTitle,
} from "./board-layout.ts";
import { useShownTicket } from "./shown.ts";
import type { TicketViewProps } from "./view.ts";

const EMPTY_COLUMN = "No tickets";
/** The root frame's gutter on each side. */
const SHELL_SIDES = 2;
/** The header's two rows, the notice line and the footer, and the Tickets page's filter row. */
const SHELL_ROWS = 5;

/** Where the cursor is: a column, and a card in it or none. */
interface Cursor {
  readonly column: number;
  /** -1 on an empty column. */
  readonly card: number;
  readonly id: number | null;
}

/**
 * The cursor resting on an empty column, which no selection can say. It holds while the selection
 * stays what it was and the column stays empty; it is dropped as soon as either changes.
 */
interface Parked {
  readonly status: number;
  readonly selected: number | null;
  /** The cursor's line on screen, from the top of the column's card area, for the next move. */
  readonly slot: number;
}

/**
 * The line a sideways move aimed at, kept for the card it landed on, so a move back finds the
 * card it came from although cards differ in height.
 */
interface Aim {
  readonly id: number;
  readonly line: number;
}

/** The first column shown, and each column's first card shown, by status id. */
interface Scroll {
  readonly left: number;
  readonly tops: ReadonlyMap<number, number>;
  /** The cursor, its column and the layout dimensions, as they were last revealed for. */
  readonly revealed: string;
}

/** The column the parked cursor rests on, or -1 when it no longer applies. */
function parkedColumn(board: BoardColumns, parked: Parked | null, selected: number | null): number {
  if (parked === null || parked.selected !== selected) return -1;
  const column = board.columns.findIndex((group) => group.status.id === parked.status);
  return board.columns[column]?.tickets.length === 0 ? column : -1;
}

function boardCursor(board: BoardColumns, props: TicketViewProps, parkedAt: number): Cursor {
  if (parkedAt >= 0) return { column: parkedAt, card: -1, id: null };
  if (props.selected === null) return initialBoardCursor(board);
  const id = cursorTicket(viewTickets("board", props.tickets), props.tickets, props.selected);
  const place = id === undefined ? undefined : board.places.get(id);
  return id === undefined || place === undefined
    ? { column: 0, card: -1, id: null }
    : { ...place, id };
}

function withTop(tops: ReadonlyMap<number, number>, status: number, top: number) {
  if ((tops.get(status) ?? 0) === top) return tops;
  return new Map(tops).set(status, top);
}

function wheelSteps(event: MouseEvent): { down: number; right: number } {
  const scroll = event.scroll;
  if (scroll === undefined) return { down: 0, right: 0 };
  const steps = Math.max(1, Math.round(scroll.delta));
  switch (scroll.direction) {
    case "up":
      return { down: -steps, right: 0 };
    case "down":
      return { down: steps, right: 0 };
    case "left":
      return { down: 0, right: -1 };
    case "right":
      return { down: 0, right: 1 };
  }
}

/**
 * A column's scrollbar, in cards: it runs from the first card to the last top, so its thumb spans
 * the cards that fit at the column's end.
 */
function ColumnBar(props: {
  readonly cards: number;
  readonly lastTop: number;
  readonly top: number;
  readonly onScroll: (top: number) => void;
}) {
  const bar = useRef<ScrollBarRenderable | null>(null);
  return (
    <ScrollBar
      bar={bar}
      size={props.cards}
      view={props.cards - props.lastTop}
      position={props.top}
      onScroll={props.onScroll}
    />
  );
}

/**
 * The board: one column per status outside the backlog, in status order, each with its tickets as
 * cards in rank order. Only the columns and the cards on screen are drawn.
 */
export function BoardView(props: TicketViewProps) {
  const { tickets, statuses, focused, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const { width: screenWidth, height: screenHeight } = useScreenSize();

  const board = boardColumns(tickets, statuses);
  const { columns } = board;
  const [parked, setParked] = useState<Parked | null>(null);
  const aim = useRef<Aim | null>(null);
  const parkedAt = parkedColumn(board, parked, props.selected);
  if (parked !== null && parkedAt < 0) setParked(null);
  const cursor = boardCursor(board, props, parkedAt);
  useShownTicket(() => cursor.id);

  // The body's size is read from its last layout. Before the first one (or while hidden under a
  // pushed screen) it is the screen's less the shell's and the page's rows around it.
  const body = useRef<BoxRenderable | null>(null);
  const [, relayout] = useReducer((count: number) => count + 1, 0);
  const layoutRoom = useCallback(() => cardRoom(body.current?.height), []);
  const laidOut =
    body.current !== null && body.current.width > 0 && body.current.height > 0
      ? body.current
      : undefined;
  const width = laidOut?.width ?? Math.max(0, screenWidth - SHELL_SIDES);
  const room = laidOut === undefined ? cardRoom(screenHeight - SHELL_ROWS) : layoutRoom();
  const shown = columnsShown(width, columns.length);
  const sideways = shown < columns.length;
  const titleWidth = cardInnerWidth(width, shown, sideways);

  const [scroll, setScroll] = useState<Scroll>({ left: 0, tops: new Map(), revealed: "" });
  const cursorGroup = columns[cursor.column];
  const cursorWidth =
    cursorGroup === undefined
      ? titleWidth
      : columnTitleWidth(cursorGroup.tickets, room, titleWidth);
  // The lines through the cursor's card change when a card at or above it grows or shrinks, which
  // moves it on screen though the cursor stays; a wheel scroll leaves them. A new board width
  // reveals again even when the cursor's column keeps its width, as when its scrollbar takes back
  // what the board gave: the size handler leaves that resize to this render.
  const through =
    cursorGroup === undefined ? 0 : linesThrough(cursorGroup.tickets, cursor.card, cursorWidth);
  const revealed = `${cursor.column}:${cursorGroup?.status.id}:${cursor.id}:${cursor.card}:${through}:${shown}:${titleWidth}:${cursorWidth}`;
  let left = scroll.left;
  // Kept clamped, so a column that shrinks and grows again does not jump back.
  let tops = clampTops(scroll.tops, columns, room, titleWidth);
  if (scroll.revealed !== revealed) {
    left = reveal(left, cursor.column, shown, columns.length);
    if (cursorGroup !== undefined && cursor.card >= 0) {
      const id = cursorGroup.status.id;
      const top = revealCard(
        tops.get(id) ?? 0,
        cursor.card,
        cursorGroup.tickets,
        room,
        cursorWidth,
      );
      tops = withTop(tops, id, top);
    }
  }
  left = clampFirst(left, shown, columns.length);
  if (scroll.revealed !== revealed || left !== scroll.left || tops !== scroll.tops) {
    setScroll({ left, tops, revealed });
  }
  const topOf = (column: number): number => {
    const group = columns[column];
    return group === undefined ? 0 : (tops.get(group.status.id) ?? 0);
  };

  const latest = useLatest({
    props,
    board,
    cursor,
    parked,
    shown,
    room,
    titleWidth,
    topOf,
    scroll: { left, tops },
  });

  const control = useMemo<BoardControl>(
    () => ({
      move(to) {
        const { board: now, cursor: at, props: view, titleWidth: base } = latest.current;
        const cards = now.columns[at.column]?.tickets ?? [];
        if (at.card < 0) return false;
        const lines = layoutRoom();
        const tw = columnTitleWidth(cards, lines, base);
        const page =
          (to === "page-up" ? pageUpFrom(cards, at.card, lines, tw) : undefined) ??
          cardsFrom(cards, latest.current.topOf(at.column), lines, tw) ??
          1;
        const next = nextIndex(at.card, to, cards.length, page);
        const ticket = cards[next];
        if (next === at.card || ticket === undefined) return false;
        view.onSelect(ticket.id);
        return true;
      },
      side(step) {
        const {
          board: now,
          cursor: at,
          parked: rest,
          props: view,
          topOf: first,
          titleWidth: base,
        } = latest.current;
        const to = at.column + step;
        const group = now.columns[to];
        if (group === undefined) return false;
        // The cursor's line on screen, kept to the cards shown when a wheel scrolled it away: a
        // parked cursor's as it parked, a card's the line the last sideways move aimed at while
        // that line is on the card, else where the card starts.
        const lines = layoutRoom();
        let slot = rest?.slot ?? 0;
        if (at.card >= 0) {
          const from = now.columns[at.column]?.tickets ?? [];
          const fromWidth = columnTitleWidth(from, lines, base);
          const start = cardLine(from, first(at.column), at.card, lines, fromWidth);
          const height = cardHeight(from[at.card] as TicketRecord, fromWidth);
          const aimed = aim.current;
          const onCard = aimed !== null && aimed.id === at.id && aimed.line >= start;
          slot = onCard && aimed.line < start + height ? aimed.line : start;
        }
        const toWidth = columnTitleWidth(group.tickets, lines, base);
        const ticket = group.tickets[cardAtLine(group.tickets, first(to), slot, lines, toWidth)];
        if (ticket === undefined) {
          aim.current = null;
          setParked({ status: group.status.id, selected: view.selected, slot });
        } else {
          aim.current = { id: ticket.id, line: slot };
          setParked(null);
          view.onSelect(ticket.id);
        }
        return true;
      },
    }),
    [latest, layoutRoom],
  );
  useControl(BOARDS, target, control);
  useCommandLayer(BOARD_LAYER, { target, ...given({ active }) });

  const onCard = useCallback(
    (id: number) => {
      const { cursor: at, props: now } = latest.current;
      if (at.id === id && now.selected === id) {
        now.onOpen(id);
      } else {
        setParked(null);
        now.onSelect(id);
      }
    },
    [latest],
  );

  const onColumnDown = useCallback(
    (group: StatusGroup) => {
      if (group.tickets.length > 0) return;
      setParked({ status: group.status.id, selected: latest.current.props.selected, slot: 0 });
    },
    [latest],
  );

  const scrollSideways = useCallback(
    (by: number) => {
      const { shown: fits, board: now } = latest.current;
      setScroll((current) => {
        const next = clampFirst(current.left + by, fits, now.columns.length);
        return next === current.left ? current : { ...current, left: next };
      });
    },
    [latest],
  );

  const onWheel = useCallback(
    (group: StatusGroup, event: MouseEvent) => {
      const { down, right } = wheelSteps(event);
      if (right !== 0) scrollSideways(right);
      if (down === 0) return;
      const lines = layoutRoom();
      const cards = group.tickets;
      const tw = columnTitleWidth(cards, lines, latest.current.titleWidth);
      setScroll((current) => {
        const from = clampTop(current.tops.get(group.status.id) ?? 0, cards, lines, tw);
        const tops = withTop(
          current.tops,
          group.status.id,
          clampTop(from + down, cards, lines, tw),
        );
        return tops === current.tops ? current : { ...current, tops };
      });
    },
    [latest, layoutRoom, scrollSideways],
  );

  const onBarScroll = useCallback(
    (status: number, position: number) => {
      const lines = layoutRoom();
      const cards = latest.current.board.columns.find(
        (group) => group.status.id === status,
      )?.tickets;
      if (cards === undefined) return;
      const tw = columnTitleWidth(cards, lines, latest.current.titleWidth);
      const top = clampTop(Math.round(position), cards, lines, tw);
      setScroll((current) => {
        const tops = withTop(current.tops, status, top);
        return tops === current.tops ? current : { ...current, tops };
      });
    },
    [latest, layoutRoom],
  );

  // A new width redraws when it changes the columns that fit or the card text width. A new height
  // redraws, keeps every column's first card within it, so a taller board has no blank rows, and
  // scrolls the cursor's column to show its card.
  const onSize = useCallback(
    function (this: BoxRenderable) {
      if (this.width <= 0 || this.height <= 0) return;
      const {
        board: now,
        cursor: at,
        shown: fits,
        room: drawnRoom,
        titleWidth: drawnTitleWidth,
        scroll: drawn,
      } = latest.current;
      const nextShown = columnsShown(this.width, now.columns.length);
      const nextSideways = nextShown < now.columns.length;
      const nextTitleWidth = cardInnerWidth(this.width, nextShown, nextSideways);
      if (nextShown !== fits || nextTitleWidth !== drawnTitleWidth) {
        relayout();
        return;
      }
      const lines = cardRoom(this.height);
      if (lines !== drawnRoom) relayout();
      const group = now.columns[at.column];
      const fitted = (from: ReadonlyMap<number, number>) => {
        const clamped = clampTops(from, now.columns, lines, nextTitleWidth);
        if (group === undefined || at.card < 0) return clamped;
        const top = clamped.get(group.status.id) ?? 0;
        const tw = columnTitleWidth(group.tickets, lines, nextTitleWidth);
        return withTop(
          clamped,
          group.status.id,
          revealCard(top, at.card, group.tickets, lines, tw),
        );
      };
      if (fitted(drawn.tops) === drawn.tops) return;
      setScroll((current) => {
        const tops = fitted(current.tops);
        return tops === current.tops ? current : { ...current, tops };
      });
    },
    [latest],
  );

  const lit = focused;
  const cursorBackground = lit ? colours.selection : colours.surface;
  const cursorBorder = lit ? colours.focus : colours.mutedText;

  const card = (ticket: TicketRecord, here: boolean, textWidth: number): ReactNode => {
    const id = `#${ticket.id}`;
    const changed = props.changedTickets?.has(ticket.id) === true;
    const [firstTitle, secondTitle] = wrapCardTitle(id, ticket.title, textWidth);
    const tags = ticket.tags.map((tag) => `#${tag}`).join(" ");
    const assignee = ticket.assignee === null ? "" : `@${ticket.assignee}`;
    const hasMeta = tags !== "" || assignee !== "";
    return (
      <box
        key={ticket.id}
        border
        borderColor={here ? cursorBorder : colours.border}
        flexDirection="column"
        height={cardHeight(ticket, textWidth)}
        flexShrink={0}
        paddingRight={1}
        {...given({ backgroundColor: here ? cursorBackground : undefined })}
        onMouseDown={() => onCard(ticket.id)}
      >
        <box flexDirection="row" height={1}>
          {changed ? <ChangedMark /> : <Line width={1}>{""}</Line>}
          <box flexDirection="row" flexGrow={1} columnGap={1}>
            <Line width={lineWidth(id)} fg={colours.mutedText}>
              {id}
            </Line>
            <Line grow bold>
              {firstTitle}
            </Line>
          </box>
        </box>
        {secondTitle !== undefined && (
          <box flexDirection="row" height={1} paddingLeft={1}>
            <Line grow bold>
              {secondTitle}
            </Line>
          </box>
        )}
        {hasMeta && (
          <box flexDirection="row" height={1} columnGap={1} paddingLeft={1}>
            <Line grow fg={colours.accent}>
              {tags}
            </Line>
            {assignee !== "" && (
              <Line width={lineWidth(assignee)} shrink fg={colours.focus}>
                {assignee}
              </Line>
            )}
          </box>
        )}
        {ticket.milestone !== null && (
          <box flexDirection="row" height={1} paddingLeft={1}>
            <Line grow fg={colours.mutedText}>{`${icons.milestone} ${ticket.milestone}`}</Line>
          </box>
        )}
      </box>
    );
  };

  const column = (group: StatusGroup, index: number): ReactNode => {
    const { status } = group;
    const tone = colours[STATUS_TOKENS[status.category]];
    const count = String(group.tickets.length);
    const here = index === cursor.column;
    const top = topOf(index);
    const barred = overflows(group.tickets, room, titleWidth);
    const tw = columnTitleWidth(group.tickets, room, titleWidth);
    const visibleCount =
      cardsFrom(group.tickets, top, room, tw) ?? Math.ceil(screenHeight / CARD_HEIGHT);
    const cards: ReactNode[] = [];
    const end = Math.min(group.tickets.length, top + visibleCount);
    for (let at = top; at < end; at++) {
      const ticket = group.tickets[at] as TicketRecord;
      cards.push(card(ticket, here && at === cursor.card, tw));
    }
    const parkedHere = here && cursor.card < 0;
    return (
      <box
        key={status.id}
        border
        borderColor={here && lit ? colours.focus : colours.border}
        flexDirection="column"
        flexGrow={1}
        flexBasis={0}
        minWidth={0}
        overflow="hidden"
        onMouseDown={() => onColumnDown(group)}
        onMouseScroll={(event: MouseEvent) => onWheel(group, event)}
      >
        <box flexDirection="row" height={1} flexShrink={0} columnGap={1} paddingX={1}>
          <Line width={1} fg={tone}>
            {icons[STATUS_ICONS[status.category]]}
          </Line>
          <Line grow bold fg={tone}>
            {status.name}
          </Line>
          <Line width={lineWidth(count)} fg={colours.mutedText}>
            {count}
          </Line>
        </box>
        <box flexDirection="row" flexGrow={1} flexBasis={0} overflow="hidden">
          <box
            flexDirection="column"
            flexGrow={1}
            flexBasis={0}
            minWidth={0}
            marginRight={barred ? 1 : 0}
            overflow="hidden"
          >
            {group.tickets.length === 0 ? (
              <box
                flexDirection="row"
                height={1}
                flexShrink={0}
                paddingX={1}
                {...given({ backgroundColor: parkedHere ? cursorBackground : undefined })}
              >
                <Line grow fg={colours.mutedText}>
                  {EMPTY_COLUMN}
                </Line>
              </box>
            ) : (
              cards
            )}
          </box>
          {barred && (
            <ColumnBar
              cards={group.tickets.length}
              lastTop={clampTop(group.tickets.length, group.tickets, room, tw)}
              top={top}
              onScroll={(position) => onBarScroll(status.id, position)}
            />
          )}
        </box>
      </box>
    );
  };

  const sideMark = (side: -1 | 1, hidden: boolean): ReactNode => (
    <box
      width={SIDE_MARK}
      flexShrink={0}
      flexDirection="column"
      paddingTop={1}
      onMouseDown={() => scrollSideways(side)}
    >
      <Line width={SIDE_MARK} fg={colours.mutedText}>
        {hidden ? (side < 0 ? icons.moreLeft : icons.moreRight) : ""}
      </Line>
    </box>
  );

  return (
    <kit-box
      ref={target}
      focusable
      focused={focused}
      border={false}
      flexDirection="column"
      flexGrow={1}
      flexBasis={0}
      onMouseDown={() => latest.current.props.onFocusRequest()}
    >
      <box
        flexDirection="row"
        flexGrow={1}
        flexBasis={0}
        columnGap={COLUMN_GAP}
        overflow="hidden"
        ref={body}
        onSizeChange={onSize}
      >
        {columns.length === 0 ? (
          <Line grow fg={colours.mutedText}>
            No statuses outside the backlog
          </Line>
        ) : (
          <>
            {sideways && sideMark(-1, left > 0)}
            {columns.slice(left, left + shown).map((group, at) => column(group, left + at))}
            {sideways && sideMark(1, left + shown < columns.length)}
          </>
        )}
      </box>
    </kit-box>
  );
}
