import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import type { TicketRecord } from "../../../../src/core/ticket.ts";
import type { ProjectState } from "../../../../src/tui/state/app-state.ts";
import { type LayoutOptions, layoutPage } from "../../../../src/tui/widgets/markdown/layout.ts";
import type { PageLayout, PageLine, RunStyle } from "../../../../src/tui/widgets/markdown/runs.ts";

/** A ticket in its status, `category` by default, with nothing else set. */
export function ticketRecord(
  id: number,
  title: string,
  category: TicketRecord["category"],
  extra: Partial<TicketRecord> = {},
): TicketRecord {
  return {
    id,
    title,
    description: null,
    status: category,
    category,
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "2026-11-20T10:00:00.000Z",
    updated: "2026-11-21T12:00:00.000Z",
    etag: "AAAAAA",
    ...extra,
  };
}

/** A loaded project named demo, holding what is given and nothing else. */
export function projectState(parts: Partial<ProjectState> = {}): ProjectState {
  return {
    handle: {
      id: "01900000-0000-7000-8000-000000000000" as never,
      name: "demo",
      close: async () => {},
    },
    name: "demo",
    settings: [],
    statuses: [],
    tickets: [],
    hideDoneBefore: null,
    milestones: [],
    plans: [],
    folders: [],
    collapsedFolders: new Set(),
    pages: [],
    bodies: new Map(),
    openThreadCounts: {},
    pageThreads: new Map(),
    inboxThreads: undefined,
    ticketComments: new Map(),
    ...parts,
  };
}

/** The page's source laid out at a width, with the unicode icons and its own source lines. */
export function laidOut(
  source: string,
  width: number,
  options: Partial<LayoutOptions> = {},
): PageLayout {
  const lines = source.split(/\r\n|\r|\n/);
  return layoutPage(parsePage(source), {
    width,
    icons: ICONS.unicode,
    sourceLine: (line) => lines[line] ?? "",
    ...options,
  });
}

export function lineText(line: PageLine): string {
  return line.runs.map((run) => run.text).join("");
}

/** Each line's text, its spaces at the end trimmed. */
export function texts(layout: PageLayout): string[] {
  return layout.lines.map((line) => lineText(line).trimEnd());
}

/** A style as a person reads it: its token, `on` its background, then its attributes. */
export function styleName(style: RunStyle): string {
  const parts: string[] = [style.fg];
  if (style.bg !== undefined) parts.push(`on ${style.bg}`);
  for (const flag of ["bold", "italic", "underline", "strike"] as const) {
    if (style[flag] === true) parts.push(flag);
  }
  return parts.join(" ");
}

const graphemes = new Intl.Segmenter(undefined, { granularity: "grapheme" });
const WORD = /[\p{L}\p{N}]/u;

/**
 * The style of each place `text` stands on a line as a word (not inside a longer word): the styles
 * of its non-blank cells, joined with ` + ` when they differ. How the line splits into runs does
 * not matter.
 */
export function stylesOf(layout: PageLayout, text: string): string[] {
  const wanted = [...graphemes.segment(text)].map(({ segment }) => segment);
  const out: string[] = [];
  for (const line of layout.lines) {
    const cells = line.runs.flatMap((run) =>
      [...graphemes.segment(run.text)].map(({ segment }) => ({
        char: segment,
        style: styleName(run.style),
      })),
    );
    const startsWord = WORD.test(wanted[0] ?? "");
    const endsWord = WORD.test(wanted.at(-1) ?? "");
    for (let at = 0; at + wanted.length <= cells.length; at++) {
      if (!wanted.every((char, n) => cells[at + n]?.char === char)) continue;
      if (startsWord && WORD.test(cells[at - 1]?.char ?? "")) continue;
      if (endsWord && WORD.test(cells[at + wanted.length]?.char ?? "")) continue;
      const found = cells.slice(at, at + wanted.length).filter(({ char }) => char.trim() !== "");
      out.push([...new Set(found.map(({ style }) => style))].join(" + "));
      at += wanted.length - 1;
    }
  }
  return out;
}
