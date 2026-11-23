import type { BoxRenderable, MouseEvent } from "@opentui/core";
import { useTerminalDimensions } from "@opentui/react";
import { type ReactNode, useCallback, useMemo, useReducer, useRef, useState } from "react";
import { STATUS_ICONS } from "../../core/icons.ts";
import { STATUS_TOKENS } from "../../core/themes/tokens.ts";
import type { TicketRecord } from "../../core/ticket.ts";
import { useCommandLayer } from "../commands/layers.tsx";
import { cursorTicket, type StatusGroup, viewTickets } from "../state/tickets.ts";
import { useColours, useIcons } from "../theme.tsx";
import { useControl, useLatest } from "../widgets/controls.ts";
import { lineWidth } from "../widgets/cut.ts";
import { given } from "../widgets/given.ts";
import type { KitBoxRenderable } from "../widgets/renderables.ts";
import { nextIndex } from "../widgets/rows.tsx";
import { Line } from "../widgets/text.tsx";
import { BOARD_LAYER, BOARDS, type BoardControl } from "./board-commands.ts";
import {
  type BoardColumns,
  boardColumns,
  CARD_GAP,
  CARD_HEIGHT,
  COLUMN_CHROME,
  COLUMN_GAP,
  cardsTall,
  clampFirst,
  clampTops,
  columnsShown,
  landing,
  reveal,
  SIDE_MARK,
} from "./board-layout.ts";
import { useShownTicket } from "./shown.ts";
import type { TicketViewProps } from "./view.ts";

const EMPTY_COLUMN = "No tickets";
/** The root frame's border on each side and its left padding. */
const SHELL_SIDES = 3;
/** The root frame's borders, header, notice line and footer, and the Tickets page's view tabs. */
const SHELL_ROWS = 6;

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
  /** The cursor's height on screen, in cards, for the next move into a column. */
  readonly slot: number;
}

/** The first column shown, and each column's first card shown, by status id. */
interface Scroll {
  readonly left: number;
  readonly tops: ReadonlyMap<number, number>;
  /** The cursor, its column and the columns that fit, as they were last revealed for. */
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
 * The board: one column per status outside the backlog, in status order, each with its tickets as
 * cards in rank order. Only the columns and the cards on screen are drawn.
 */
export function BoardView(props: TicketViewProps) {
  const { tickets, statuses, focused, active } = props;
  const colours = useColours();
  const icons = useIcons();
  const target = useRef<KitBoxRenderable | null>(null);
  const { width: screenWidth, height: screenHeight } = useTerminalDimensions();

  const board = boardColumns(tickets, statuses);
  const { columns } = board;
  const [parked, setParked] = useState<Parked | null>(null);
  const parkedAt = parkedColumn(board, parked, props.selected);
  if (parked !== null && parkedAt < 0) setParked(null);
  const cursor = boardCursor(board, props, parkedAt);
  useShownTicket(() => cursor.id);

  // The body's size is read from its last layout. Before the first one it is the screen's less the
  // shell's and the page's rows around it, which a wrong guess costs one more frame.
  const body = useRef<BoxRenderable | null>(null);
  const [, relayout] = useReducer((count: number) => count + 1, 0);
  const layoutTall = useCallback(() => cardsTall((body.current?.height ?? 0) - COLUMN_CHROME), []);
  const laidOut = body.current !== null && body.current.width > 0 ? body.current : undefined;
  const width = laidOut?.width ?? Math.max(0, screenWidth - SHELL_SIDES);
  const tall =
    laidOut === undefined ? cardsTall(screenHeight - SHELL_ROWS - COLUMN_CHROME) : layoutTall();
  const shown = columnsShown(width, columns.length);
  const sideways = shown < columns.length;

  const [scroll, setScroll] = useState<Scroll>({ left: 0, tops: new Map(), revealed: "" });
  const cursorStatus = columns[cursor.column]?.status.id;
  const revealed = `${cursor.column}:${cursorStatus}:${cursor.id}:${cursor.card}:${shown}`;
  let left = scroll.left;
  // Kept clamped, so a column that shrinks and grows again does not jump back.
  let tops = clampTops(scroll.tops, columns, tall);
  if (scroll.revealed !== revealed) {
    left = reveal(left, cursor.column, shown, columns.length);
    const group = columns[cursor.column];
    if (group !== undefined && cursor.card >= 0) {
      const top = reveal(tops.get(group.status.id) ?? 0, cursor.card, tall, group.tickets.length);
      tops = withTop(tops, group.status.id, top);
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
    tall,
    topOf,
    scroll: { left, tops },
  });

  const control = useMemo<BoardControl>(
    () => ({
      move(to) {
        const { board: now, cursor: at, props: view } = latest.current;
        const cards = now.columns[at.column]?.tickets ?? [];
        if (at.card < 0) return false;
        const next = nextIndex(at.card, to, cards.length, layoutTall() ?? 1);
        const ticket = cards[next];
        if (next === at.card || ticket === undefined) return false;
        view.onSelect(ticket.id);
        return true;
      },
      side(step) {
        const { board: now, cursor: at, parked: rest, props: view, topOf: first } = latest.current;
        const to = at.column + step;
        const group = now.columns[to];
        if (group === undefined) return false;
        // The cursor's height on screen, kept to the rows shown when a wheel scrolled it away.
        const height = layoutTall();
        const place = at.card >= 0 ? at.card - first(at.column) : (rest?.slot ?? 0);
        const slot = Math.max(0, height === undefined ? place : Math.min(place, height - 1));
        const ticket = group.tickets[landing(first(to), slot, group.tickets.length)];
        if (ticket === undefined) {
          setParked({ status: group.status.id, selected: view.selected, slot });
        } else {
          setParked(null);
          view.onSelect(ticket.id);
        }
        return true;
      },
    }),
    [latest, layoutTall],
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
      const page = layoutTall();
      setScroll((current) => {
        const count = group.tickets.length;
        const from = clampFirst(current.tops.get(group.status.id) ?? 0, page, count);
        const tops = withTop(current.tops, group.status.id, clampFirst(from + down, page, count));
        return tops === current.tops ? current : { ...current, tops };
      });
    },
    [layoutTall, scrollSideways],
  );

  // A new width redraws when it changes the columns that fit. A new height redraws when it changes
  // the whole cards that fit, keeps every column's first card within it, so a taller board has no
  // blank rows, and scrolls the cursor's column to show its card.
  const onSize = useCallback(
    function (this: BoxRenderable) {
      if (this.width <= 0 || this.height <= 0) return;
      const {
        board: now,
        cursor: at,
        shown: fits,
        tall: drawnTall,
        scroll: drawn,
      } = latest.current;
      if (columnsShown(this.width, now.columns.length) !== fits) {
        relayout();
        return;
      }
      const height = cardsTall(this.height - COLUMN_CHROME);
      if (height !== drawnTall) relayout();
      const group = now.columns[at.column];
      const fitted = (from: ReadonlyMap<number, number>) => {
        const clamped = clampTops(from, now.columns, height);
        if (group === undefined || at.card < 0) return clamped;
        const count = group.tickets.length;
        const top = clamped.get(group.status.id) ?? 0;
        return withTop(clamped, group.status.id, reveal(top, at.card, height, count));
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
  // Once laid out, a column draws only the whole cards that fit, so no part card shows at its
  // bottom. Before that a screen's height of them, clipped, is always enough.
  const most = tall ?? Math.ceil(screenHeight / (CARD_HEIGHT + CARD_GAP));

  const card = (ticket: TicketRecord, here: boolean): ReactNode => {
    const tags = ticket.tags.map((tag) => `#${tag}`).join(" ");
    const assignee = ticket.assignee === null ? "" : `@${ticket.assignee}`;
    const id = `#${ticket.id}`;
    return (
      <box
        key={ticket.id}
        border
        borderColor={here ? cursorBorder : colours.border}
        flexDirection="column"
        height={CARD_HEIGHT}
        flexShrink={0}
        paddingX={1}
        {...given({ backgroundColor: here ? cursorBackground : undefined })}
        onMouseDown={() => onCard(ticket.id)}
      >
        <box flexDirection="row" height={1} columnGap={1}>
          <Line width={lineWidth(id)} fg={colours.mutedText}>
            {id}
          </Line>
          <Line grow bold>
            {ticket.title}
          </Line>
        </box>
        <box flexDirection="row" height={1} columnGap={1}>
          <Line grow fg={colours.accent}>
            {tags}
          </Line>
          {assignee !== "" && (
            <Line width={lineWidth(assignee)} shrink fg={colours.focus}>
              {assignee}
            </Line>
          )}
        </box>
      </box>
    );
  };

  const column = (group: StatusGroup, index: number): ReactNode => {
    const { status } = group;
    const tone = colours[STATUS_TOKENS[status.category]];
    const count = String(group.tickets.length);
    const here = index === cursor.column;
    const top = topOf(index);
    const cards: ReactNode[] = [];
    const end = Math.min(group.tickets.length, top + most);
    for (let at = top; at < end; at++) {
      const ticket = group.tickets[at] as TicketRecord;
      cards.push(card(ticket, here && at === cursor.card));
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
            {status.name.toUpperCase()}
          </Line>
          <Line width={lineWidth(count)} fg={colours.mutedText}>
            {count}
          </Line>
        </box>
        <box flexDirection="column" flexGrow={1} flexBasis={0} rowGap={CARD_GAP} overflow="hidden">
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
