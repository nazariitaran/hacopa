// The layout blocks: tabs, expanders, callouts and columns. Pure: no OpenTUI or React.
import { CALLOUT_TONES, type CalloutTone } from "../../../core/markdown/block-specs.ts";
import type { ContainerNode, PageNode } from "../../../core/markdown/segments.ts";
import type { ColourToken } from "../../../core/themes/tokens.ts";
import {
  type BlockView,
  cutRuns,
  type Laid,
  movedRegions,
  type PageLine,
  padRuns,
  prefixed,
  type Run,
  type RunStyle,
  runsWidth,
  type Stop,
  shiftedStop,
  stacked,
  type ViewContext,
} from "./runs.ts";
import { wrapTokens } from "./wrap.ts";

const TEXT: RunStyle = { fg: "text" };
const TITLE: RunStyle = { fg: "text", bold: true };
const MUTED: RunStyle = { fg: "mutedText" };
const RULE: RunStyle = { fg: "border" };
/** Columns narrower than this stack one below the other. */
const LEAST_COLUMN = 24;
const TAB_GAP = 1;
const BLANK: Laid = { lines: [{ runs: [] }], stops: [] };

function isBlock(node: PageNode, name: string): node is ContainerNode {
  return node.kind === "container" && node.name === name;
}

function childrenOf(node: PageNode): readonly PageNode[] {
  return node.kind === "container" ? node.children : [];
}

/** Parts one below the other with a blank line between each two that draw something. */
function apart(parts: readonly Laid[]): Laid {
  const shown: Laid[] = [];
  for (const part of parts) {
    if (part.lines.length === 0) continue;
    if (shown.length > 0) shown.push(BLANK);
    shown.push(part);
  }
  return stacked(shown);
}

/**
 * A title wrapped after a mark, the lines after the first hung under its text. Too narrow for the
 * mark beside a cell of text, the mark is left out.
 */
function marked(mark: readonly Run[], title: string, style: RunStyle, width: number): Laid {
  const markCells = runsWidth(mark);
  const room = width > markCells ? width - markCells : width;
  const text = wrapTokens([{ text: title }], style, room, undefined).map((runs) => ({ runs }));
  if (room === width) return { lines: text, stops: [] };
  return prefixed({ lines: text, stops: [] }, mark, [{ text: " ".repeat(markCells), style: TEXT }]);
}

/** A stop over lines from the first, from their first column to the widest one's end. */
function stopOver(key: string, lines: readonly PageLine[], actions: Stop["actions"]): Stop {
  let to = 1;
  for (const line of lines) to = Math.max(to, runsWidth(line.runs));
  return { key, line: 0, height: Math.max(1, lines.length), from: 0, to, actions };
}

/** Lines indented by `cells` when the width leaves a cell of text beside them. */
function indented(laid: Laid, cells: number, width: number): Laid {
  if (width <= cells) return laid;
  return prefixed(laid, [{ text: " ".repeat(cells), style: TEXT }]);
}

// ---------------------------------------------------------------------------------------------
// Tabs

interface TabPlace {
  readonly line: number;
  readonly from: number;
  readonly to: number;
}

/** The row of tabs, wrapped to the width, with where each tab stands on it. */
function tabRow(
  labels: readonly string[],
  open: number,
  context: ViewContext,
): { lines: PageLine[]; places: TabPlace[] } {
  const { width, icons } = context;
  const lines: Run[][] = [];
  const places: TabPlace[] = [];
  let line: Run[] = [];
  let used = 0;
  for (const [index, label] of labels.entries()) {
    const on = index === open;
    const tab: Run[] = [
      on ? { text: icons.openTab, style: { fg: "accent" } } : { text: " ", style: TEXT },
      { text: " ", style: TEXT },
      { text: label, style: on ? { fg: "accent", bold: true } : MUTED },
    ];
    if (used > 0 && used + TAB_GAP + runsWidth(tab) > width) {
      lines.push(line);
      line = [];
      used = 0;
    }
    if (used > 0) {
      line.push({ text: " ".repeat(TAB_GAP), style: TEXT });
      used += TAB_GAP;
    }
    const shown = cutRuns(tab, width - used, true);
    places.push({ line: lines.length, from: used, to: used + runsWidth(shown) });
    line.push(...shown);
    used += runsWidth(shown);
  }
  lines.push(line);
  return { lines: lines.map((runs) => ({ runs })), places };
}

/**
 * `::: tabs` holding `::: tab <title>` blocks: a row of the tabs, a stop that `left`, `right` and
 * a click switch, over the open tab's body. Only the open tab is laid out, so the others have no
 * stops. What is not a tab draws below.
 */
const TABS: BlockView = {
  layout(node, context) {
    const children = childrenOf(node);
    const tabs = children.filter((child) => isBlock(child, "tab"));
    if (tabs.length === 0) return context.nodes(children, context.width);
    const rest = children.filter((child) => !isBlock(child, "tab"));
    const key = `${node.id}:tab`;
    const last = tabs.length - 1;
    const current = () => Math.max(0, Math.min(last, context.state.get(key, 0)));
    const open = current();
    const labels = tabs.map((tab, index) =>
      tab.title.length > 0 ? tab.title : `Tab ${index + 1}`,
    );
    const row = tabRow(labels, open, context);
    // Past the first or the last tab the row still keeps the key, so it does not move focus away.
    const switchTo = (index: number) => {
      if (index >= 0 && index <= last) context.state.set(key, index);
    };
    const stop = stopOver(`${node.id}:tabs`, row.lines, {
      previous: () => switchTo(current() - 1),
      next: () => switchTo(current() + 1),
      click: (at) => {
        const place = row.places.findIndex(
          (each) =>
            each.line === at?.line &&
            (at?.column ?? -1) >= each.from &&
            (at?.column ?? -1) < each.to,
        );
        return place < 0 ? false : switchTo(place);
      },
    });
    const rule: Laid = {
      lines: [{ runs: [{ text: "─".repeat(context.width), style: RULE }] }],
      stops: [],
    };
    const body = context.nodes(childrenOf(tabs[open] ?? node), context.width);
    const tabbed = stacked([{ lines: row.lines, stops: [stop] }, rule, body]);
    return apart([tabbed, context.nodes(rest, context.width)]);
  },
};

/** A `::: tab` outside `tabs`: its title, then what it holds. */
const TAB: BlockView = {
  layout(node, context) {
    const body = context.nodes(childrenOf(node), context.width);
    if (node.title.length === 0) return body;
    return stacked([marked([], node.title, TITLE, context.width), body]);
  },
};

// ---------------------------------------------------------------------------------------------
// Expanders

/**
 * `::: details <title>`, closed unless it has `open=yes`: its title line is a stop that `enter`,
 * `space` and a click open and close. A closed one lays out nothing of its body, so it has no stops.
 */
const DETAILS: BlockView = {
  layout(node, context) {
    const key = `${node.id}:open`;
    const initial = node.attrs.open === "yes";
    const isOpen = () => context.state.get(key, initial);
    const open = isOpen();
    const icon = open ? context.icons.expanded : context.icons.collapsed;
    const title = node.title.length > 0 ? node.title : "Details";
    const mark: Run[] = [
      { text: icon, style: { fg: "accent" } },
      { text: " ", style: TEXT },
    ];
    const head = marked(mark, title, TITLE, context.width);
    const flip = () => context.state.set(key, !isOpen());
    const stop = stopOver(`${node.id}:details`, head.lines, {
      act: flip,
      toggle: flip,
      click: flip,
    });
    const titled: Laid = { lines: head.lines, stops: [stop] };
    if (!open) return titled;
    const room = context.width > 2 ? context.width - 2 : context.width;
    const body = indented(context.nodes(childrenOf(node), room), 2, context.width);
    return stacked([titled, body]);
  },
};

// ---------------------------------------------------------------------------------------------
// Callouts

const TONE_COLOURS: { readonly [K in CalloutTone]: ColourToken } = {
  note: "accent",
  tip: "success",
  warning: "warning",
  danger: "error",
};

const TONE_TITLES: { readonly [K in CalloutTone]: string } = {
  note: "Note",
  tip: "Tip",
  warning: "Warning",
  danger: "Danger",
};

function toneOf(node: { readonly attrs: Record<string, string> }): CalloutTone {
  return CALLOUT_TONES.find((tone) => tone === node.attrs.tone) ?? "note";
}

/**
 * `::: callout [tone=<tone>] [title]`: a bar and an icon in the tone's colour, then the title, or the
 * tone's name, and the body. A tone the spec does not allow draws as a note.
 */
const CALLOUT: BlockView = {
  layout(node, context) {
    const tone = toneOf(node);
    const colour: RunStyle = { fg: TONE_COLOURS[tone] };
    const icons = context.icons;
    const icon = { note: icons.note, tip: icons.tip, warning: icons.warning, danger: icons.danger };
    const barred = context.width > 2;
    const room = barred ? context.width - 2 : context.width;
    const title = node.title.length > 0 ? node.title : TONE_TITLES[tone];
    const head = marked(
      [
        { text: icon[tone], style: colour },
        { text: " ", style: TEXT },
      ],
      title,
      TITLE,
      room,
    );
    const inner = stacked([head, context.nodes(childrenOf(node), room)]);
    return barred ? prefixed(inner, [{ text: "┃ ", style: colour }]) : inner;
  },
};

// ---------------------------------------------------------------------------------------------
// Columns

/** Parts side by side, each `width` cells wide, `gap` cells apart; each stop moves right with its part. */
function beside(parts: readonly Laid[], width: number, gap: number): Laid {
  const height = Math.max(0, ...parts.map((part) => part.lines.length));
  const lines: PageLine[] = [];
  for (let row = 0; row < height; row++) {
    const shown = parts.map((part) => part.lines[row]?.runs ?? []);
    // Each part but the last that has something after it is padded out to its width.
    let last = shown.length - 1;
    while (last > 0 && (shown[last]?.length ?? 0) === 0) last--;
    const runs: Run[] = [];
    for (let index = 0; index < last; index++) {
      runs.push(...padRuns(shown[index] ?? [], width, TEXT), {
        text: " ".repeat(gap),
        style: TEXT,
      });
    }
    runs.push(...(shown[last] ?? []));
    const regions = parts.flatMap(
      (part, index) => movedRegions(part.lines[row], index * (width + gap)).regions ?? [],
    );
    lines.push(regions.length === 0 ? { runs } : { runs, regions });
  }
  const stops = parts.flatMap((part, index) => {
    const shift = index * (width + gap);
    return part.stops.map((stop) => shiftedStop(stop, () => shift));
  });
  return { lines, stops };
}

/**
 * `::: columns` holding `::: column` blocks, side by side, as wide as each other and a cell apart;
 * they stack when a column would be narrower than 24 cells. What is not a column draws below.
 */
const COLUMNS: BlockView = {
  layout(node, context) {
    const children = childrenOf(node);
    const columns = children.filter((child) => isBlock(child, "column"));
    if (columns.length === 0) return context.nodes(children, context.width);
    const rest = context.nodes(
      children.filter((child) => !isBlock(child, "column")),
      context.width,
    );
    const count = columns.length;
    const width = Math.floor((context.width - (count - 1)) / count);
    if (count === 1 || width < LEAST_COLUMN) {
      const stack = columns.map((column) => context.nodes(column.children, context.width));
      return apart([...stack, rest]);
    }
    const parts = columns.map((column) => context.nodes(column.children, width));
    return apart([beside(parts, width, 1), rest]);
  },
};

/** A `::: column` outside `columns`: what it holds. */
const COLUMN: BlockView = {
  layout: (node, context) => context.nodes(childrenOf(node), context.width),
};

export const LAYOUT_VIEWS = {
  tabs: TABS,
  tab: TAB,
  details: DETAILS,
  callout: CALLOUT,
  columns: COLUMNS,
  column: COLUMN,
} as const satisfies { readonly [name: string]: BlockView };
