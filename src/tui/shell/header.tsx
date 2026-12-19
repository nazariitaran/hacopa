import type { AppStore, PlainScreenKind, ScreenKind } from "../state/app-state.ts";
import { unreadCount } from "../state/inbox.ts";
import type { RefreshChanges } from "../state/refresh-changes.ts";
import { useColours, useIcons } from "../theme.tsx";
import { cut, lineWidth, oneLine } from "../widgets/cut.ts";
import { useScreenSize } from "../widgets/screen-size.ts";
import { Line } from "../widgets/text.tsx";
import { useAppState, useAppStore } from "./app-slot.tsx";
import { leaveForPage, leaveScreens } from "./leave.ts";
import { litTab, pushedScreen, screenName, screenUnder } from "./screen-names.ts";
import type { ScreenSet } from "./screens.tsx";

const PADDING = 1;
const BACK = "‹ ";

/** The roomy spacing, then the tight one a narrow terminal takes before the name gives up cells. */
const SPACINGS = [
  { separator: "  │  ", tabGap: 3, viewGap: 3 },
  { separator: " │ ", tabGap: 2, viewGap: 2 },
] as const;

/** One stretch of the header row, at its column, with what a click on it does. */
interface Piece {
  readonly x: number;
  readonly text: string;
  readonly fg: string;
  readonly bold?: boolean;
  readonly onClick?: () => void;
}

/** One stretch of the rule under the header, in its own colour and line. */
interface Mark {
  readonly from: number;
  readonly to: number;
  readonly fg: string;
  readonly heavy: boolean;
}

/** Closes the screens over `id`, as the stack holds them at the click. */
function goBackTo(app: AppStore, id: number): void {
  const { screens } = app.getState();
  const at = screens.findIndex((screen) => screen.id === id);
  if (at < 0) return;
  const closing = new Set(screens.slice(at + 1).map((screen) => screen.id));
  leaveScreens(app, () => app.actions.closeOver(id), closing);
}

function changedPages(changes: RefreshChanges): ReadonlySet<ScreenKind> {
  const pages = new Set<ScreenKind>();
  if (changes.tickets.size > 0 || changes.ticketComments.size > 0) pages.add("tickets");
  if (changes.pages.size > 0) pages.add("docs");
  if (changes.inboxItems.size > 0) pages.add("inbox");
  return pages;
}

/**
 * The open project's name, a tab per page and, on the right, the views of the page on show, over a
 * rule that marks the page's tab heavy and the view's thin. A screen pushed over a page keeps that
 * page's tab marked, unless it is one apart from the pages, and where the views would be names the
 * screen it goes back to: what the screen itself is, its own heading says.
 * With no project open there is no page to open, so there are no tabs.
 */
export function Header({ screens }: { screens: ScreenSet }) {
  const colours = useColours();
  const icons = useIcons();
  const app = useAppStore();
  const state = useAppState();
  const { width } = useScreenSize();
  const name = state?.project?.name;
  const lit = state === undefined ? undefined : litTab(state, screens)?.kind;
  const pushed = state === undefined ? undefined : pushedScreen(state, screens);
  const changed = state === undefined ? new Set<ScreenKind>() : changedPages(state.refreshChanges);
  const project = state?.project ?? null;
  const unread = project === null ? 0 : unreadCount(project.inboxItems);
  const kinds =
    name === undefined
      ? []
      : (Object.keys(screens) as ScreenKind[]).filter(
          (kind): kind is PlainScreenKind => screens[kind].tab === true,
        );

  const pieces: Piece[] = [];
  const marks: Mark[] = [];
  const end = width - PADDING;

  // The right end first: the views, or the way back, which the name gives cells to.
  let right: Piece[] = [];
  const views = lit === undefined ? undefined : screens[lit].views;
  if (pushed !== undefined && state !== undefined) {
    const under = screenUnder(pushed, state, screens);
    if (under !== undefined) {
      right.push({
        x: 0,
        text: `${BACK}${oneLine(screenName(under, state, screens))}`,
        fg: colours.mutedText,
        onClick: () => {
          if (app !== undefined) goBackTo(app, under.id);
        },
      });
    }
  } else if (views !== undefined && state !== undefined && app !== undefined) {
    const selected = views.selected(state);
    for (const tab of views.tabs) {
      const on = tab.key === selected;
      right.push({
        x: 0,
        text: tab.label,
        fg: on ? colours.text : colours.mutedText,
        bold: on,
        onClick: () => views.select(app, tab.key),
      });
    }
  }

  let x = PADDING;
  if (name !== undefined) {
    const tabs = kinds.map((kind) => ({
      kind,
      title: screens[kind].title,
      count: kind === "inbox" && unread > 0 ? ` ${unread}` : "",
      mark: changed.has(kind) ? icons.changed : "",
    }));
    const pushedLabel = pushed !== undefined;
    const fullName = lineWidth(oneLine(name));
    const viewsWidth = (labels: readonly string[], gap: number) =>
      labels.reduce((sum, label, index) => sum + lineWidth(label) + (index > 0 ? gap : 0), 0);
    // The spacing and whether views show depend on the width alone, sized for the page with the
    // widest views, so the tabs stay put as pages change.
    const widestViews = (gap: number) =>
      Math.max(
        0,
        ...kinds.map((kind) =>
          viewsWidth(screens[kind].views?.tabs.map((tab) => tab.label) ?? [], gap),
        ),
      );
    const nameRoomWith = (spacing: (typeof SPACINGS)[number], views: number) => {
      const tabsWidth = tabs.reduce(
        (sum, tab, index) =>
          sum +
          lineWidth(tab.title) +
          lineWidth(tab.count) +
          lineWidth(tab.mark) +
          (index > 0 ? spacing.tabGap : 0),
        0,
      );
      return end - x - lineWidth(spacing.separator) - tabsWidth - (views > 0 ? 2 + views : 0);
    };
    let spacing = SPACINGS.find(
      (each) => nameRoomWith(each, widestViews(each.viewGap)) >= fullName,
    );
    const withViews = spacing !== undefined;
    spacing ??=
      SPACINGS.find((each) => nameRoomWith(each, 0) >= fullName) ??
      (SPACINGS.at(-1) as (typeof SPACINGS)[number]);
    if (!withViews && !pushedLabel) right = [];
    const { separator, tabGap, viewGap } = spacing;
    const rightWidth = viewsWidth(
      right.map((piece) => piece.text),
      viewGap,
    );
    const nameRoom = pushedLabel
      ? fullName
      : nameRoomWith(spacing, withViews ? widestViews(viewGap) : 0);
    const shownName = cut(oneLine(name), Math.max(1, Math.min(lineWidth(oneLine(name)), nameRoom)));
    pieces.push({ x, text: shownName, fg: colours.accent, bold: true });
    x += lineWidth(shownName);
    pieces.push({ x, text: separator, fg: colours.border });
    x += lineWidth(separator);
    for (const [index, tab] of tabs.entries()) {
      if (index > 0) x += tabGap;
      const on = tab.kind === lit;
      const start = x;
      if (tab.mark !== "") {
        pieces.push({ x, text: tab.mark, fg: colours.warning });
        x += lineWidth(tab.mark);
      }
      pieces.push({
        x,
        text: tab.title,
        fg: on ? colours.text : colours.mutedText,
        bold: on,
        onClick: () => {
          if (app !== undefined) leaveForPage(app, tab.kind);
        },
      });
      x += lineWidth(tab.title);
      if (tab.count !== "") {
        pieces.push({ x, text: tab.count, fg: colours.mutedText });
        x += lineWidth(tab.count);
      }
      if (on) marks.push({ from: start - 1, to: x + 1, fg: colours.accent, heavy: true });
    }
    if (right.length > 0) {
      const available = end - x - 2;
      if (pushedLabel) {
        const piece = right[0] as Piece;
        const text = cut(piece.text, Math.min(lineWidth(piece.text), available));
        if (available > lineWidth(BACK)) pieces.push({ ...piece, x: end - lineWidth(text), text });
      } else if (rightWidth <= available) {
        let at = end - rightWidth;
        const selected = views !== undefined && state !== undefined ? views.selected(state) : "";
        for (const [index, piece] of right.entries()) {
          if (index > 0) at += viewGap;
          pieces.push({ ...piece, x: at });
          const tab = views?.tabs[index];
          if (tab !== undefined && tab.key === selected) {
            marks.push({
              from: at,
              to: at + lineWidth(piece.text),
              fg: colours.focus,
              heavy: false,
            });
          }
          at += lineWidth(piece.text);
        }
      }
    }
  }

  return (
    <box flexDirection="column" flexShrink={0} height={2}>
      <box flexDirection="row" height={1} overflow="hidden">
        {rowOf(pieces, width, colours.text)}
      </box>
      <box flexDirection="row" height={1} overflow="hidden">
        {ruleOf(marks, width, colours.border)}
      </box>
    </box>
  );
}

function rowOf(pieces: readonly Piece[], width: number, fg: string) {
  const out = [];
  let at = 0;
  for (const [index, piece] of pieces.entries()) {
    if (piece.x > at) {
      out.push(<Line key={`gap${index}`} width={piece.x - at} fg={fg} />);
      at = piece.x;
    }
    const cells = Math.min(lineWidth(piece.text), width - at);
    if (cells <= 0) break;
    out.push(
      <box
        key={index}
        width={cells}
        flexShrink={0}
        {...(piece.onClick ? { onMouseDown: piece.onClick } : {})}
      >
        <Line width={cells} fg={piece.fg} {...(piece.bold ? { bold: true } : {})}>
          {piece.text}
        </Line>
      </box>,
    );
    at += cells;
  }
  return out;
}

function ruleOf(marks: readonly Mark[], width: number, fg: string) {
  const out = [];
  let at = 0;
  const sorted = [...marks].sort((a, b) => a.from - b.from);
  for (const [index, mark] of sorted.entries()) {
    const from = Math.max(at, mark.from);
    const to = Math.min(width, mark.to);
    if (to <= from) continue;
    if (from > at)
      out.push(
        <Line key={`r${index}`} width={from - at} fg={fg}>
          {"─".repeat(from - at)}
        </Line>,
      );
    out.push(
      <Line key={`m${index}`} width={to - from} fg={mark.fg}>
        {(mark.heavy ? "━" : "─").repeat(to - from)}
      </Line>,
    );
    at = to;
  }
  if (at < width)
    out.push(
      <Line key="rest" width={width - at} fg={fg}>
        {"─".repeat(width - at)}
      </Line>,
    );
  return out;
}
