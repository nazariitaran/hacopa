import { describe, expect, test } from "bun:test";
import { ICONS } from "../../../../src/core/icons.ts";
import { parsePage } from "../../../../src/core/markdown/segments.ts";
import type { StatusRecord } from "../../../../src/core/status.ts";
import { matchingTickets, type TicketRecord } from "../../../../src/core/ticket.ts";
import { layoutPage } from "../../../../src/tui/widgets/markdown/layout.ts";
import {
  type ReaderData,
  runsWidth,
  type ViewState,
} from "../../../../src/tui/widgets/markdown/runs.ts";

const STATUSES: readonly StatusRecord[] = [
  { id: 1, name: "Backlog", category: "backlog", position: 0, isStarting: false, isFixed: true },
  { id: 2, name: "To do", category: "unstarted", position: 1, isStarting: true, isFixed: false },
  {
    id: 3,
    name: "In progress",
    category: "started",
    position: 2,
    isStarting: false,
    isFixed: false,
  },
  { id: 4, name: "Done", category: "complete", position: 3, isStarting: false, isFixed: false },
  {
    id: 5,
    name: "Won't do",
    category: "complete",
    position: 4,
    isStarting: false,
    isFixed: false,
  },
];

function ticket(
  id: number,
  title: string,
  status: string,
  category: TicketRecord["category"],
  extra: Partial<TicketRecord> = {},
): TicketRecord {
  return {
    id,
    title,
    description: null,
    status,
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

const TICKETS: readonly TicketRecord[] = [
  ticket(3, "First in rank", "To do", "unstarted", { tags: ["docs", "tui"], assignee: "Ada" }),
  ticket(1, "Second in rank", "Done", "complete", { tags: ["cli"], assignee: "Grace" }),
  ticket(4, "Third in rank", "In progress", "started", { tags: ["docs"], assignee: null }),
  ticket(2, "Fourth in rank", "Backlog", "backlog", { tags: ["storage"], assignee: "Ada" }),
  ticket(5, "Fifth in rank", "Won't do", "complete", { tags: ["docs"], assignee: "Linus" }),
];

function dataFor(
  tickets: readonly TicketRecord[] = TICKETS,
  statuses: readonly StatusRecord[] = STATUSES,
  opened: number[] = [],
): Partial<ReaderData> {
  return {
    project: {
      handle: {
        id: "01900000-0000-7000-8000-000000000000" as never,
        name: "demo",
        close: async () => {},
      },
      name: "demo",
      settings: [],
      statuses,
      tickets,
      milestones: [],
      folders: [],
      pages: [],
      bodies: new Map(),
      openThreadCounts: {},
      pageThreads: new Map(),
      inboxThreads: undefined,
      ticketComments: new Map(),
    },
    openTicket: (id) => {
      opened.push(id);
    },
  };
}

function memoryState(): ViewState {
  const values = new Map<string, unknown>();
  return {
    get: <T>(key: string, initial: T): T => (values.has(key) ? (values.get(key) as T) : initial),
    set(key, value) {
      values.set(key, value);
    },
  };
}

function textLines(
  source: string,
  width = 80,
  options: { data?: Partial<ReaderData>; state?: ViewState } = {},
) {
  const laid = layoutPage(parsePage(source), {
    width,
    icons: ICONS.unicode,
    data: options.data ?? dataFor(),
    ...(options.state === undefined ? {} : { state: options.state }),
  });
  return {
    laid,
    lines: laid.lines.map((line) =>
      line.runs
        .map((run) => run.text)
        .join("")
        .trimEnd(),
    ),
  };
}

describe("matchingTickets", () => {
  test("matches status, category, tag and assignee ignoring case where required, in rank order", () => {
    expect(matchingTickets(TICKETS, {}).map((t) => t.id)).toEqual([3, 1, 4, 2, 5]);
    expect(matchingTickets(TICKETS, { status: "to do" }).map((t) => t.id)).toEqual([3]);
    expect(matchingTickets(TICKETS, { category: "complete" }).map((t) => t.id)).toEqual([1, 5]);
    expect(matchingTickets(TICKETS, { tag: "DOCS" }).map((t) => t.id)).toEqual([3, 4, 5]);
    expect(matchingTickets(TICKETS, { assignee: "ada" }).map((t) => t.id)).toEqual([3, 2]);
    expect(matchingTickets(TICKETS, { tag: "docs", assignee: "ada" }).map((t) => t.id)).toEqual([
      3,
    ]);
    expect(matchingTickets(TICKETS, { tag: "missing" })).toEqual([]);
  });
});

describe("::ticket-list", () => {
  test("draws matching tickets in rank order with status icon colour, id, title and assignee", () => {
    const opened: number[] = [];
    const { laid, lines } = textLines("::ticket-list", 80, {
      data: dataFor(TICKETS, STATUSES, opened),
    });
    expect(lines).toEqual([
      "○ #3 First in rank @Ada",
      "● #1 Second in rank @Grace",
      "◐ #4 Third in rank",
      "◌ #2 Fourth in rank @Ada",
      "● #5 Fifth in rank @Linus",
    ]);
    expect(laid.lines[0]?.runs[0]?.style.fg).toBe("statusUnstarted");
    expect(laid.lines[1]?.runs[0]?.style.fg).toBe("statusComplete");
    expect(laid.lines[2]?.runs[0]?.style.fg).toBe("statusStarted");
    expect(laid.lines[3]?.runs[0]?.style.fg).toBe("statusBacklog");
    expect(laid.stops).toHaveLength(5);
    laid.stops[2]?.actions.act?.();
    laid.stops[0]?.actions.click?.();
    expect(opened).toEqual([4, 3]);
  });

  test("limit shows the first n tickets and 'and N more'", () => {
    const { laid, lines } = textLines("::ticket-list limit=2");
    expect(lines).toEqual(["○ #3 First in rank @Ada", "● #1 Second in rank @Grace", "and 3 more"]);
    expect(laid.stops).toHaveLength(2);
  });

  test("says No tickets when none matches or project data is absent", () => {
    expect(textLines("::ticket-list tag=nope").lines).toEqual(["No tickets"]);
    expect(textLines("::ticket-list", 80, { data: {} }).lines).toEqual(["No tickets"]);
  });

  test("strips escape sequences from titles and assignees", () => {
    const hostile = [
      ticket(9, "\x1b]52;c;aGFja2Vk\x07Evil\x1b[31m title\x1b[0m", "To do", "unstarted", {
        assignee: "bad\x1b[31mname",
      }),
    ];
    const { lines } = textLines("::ticket-list", 80, { data: dataFor(hostile) });
    expect(lines).toEqual(["○ #9 Evil title @badname"]);
    expect(lines.join("\n")).not.toContain("\x1b");
  });
});

describe("::ticket-table", () => {
  test("draws header, rule and rows with chosen columns, sort and limit", () => {
    const { laid, lines } = textLines(
      "::ticket-table columns=id,title,status sort=status limit=3",
      60,
    );
    expect(lines[0]).toContain("#");
    expect(lines[0]).toContain("Title");
    expect(lines[0]).toContain("Status ↑");
    expect(lines[1]).toMatch(/^─+$/);
    // Status order: Backlog (#2), To do (#3), In progress (#4)
    expect(lines[2]).toContain("2");
    expect(lines[2]).toContain("Fourth in rank");
    expect(lines[3]).toContain("3");
    expect(lines[3]).toContain("First in rank");
    expect(lines[4]).toContain("4");
    expect(lines[4]).toContain("Third in rank");
    expect(lines[5]).toBe("and 2 more");
    expect(laid.stops).toHaveLength(3);
  });

  test("sortNext cycles through shown columns and back to rank order, and sortReverse flips direction", () => {
    const state = memoryState();
    const source = "::ticket-table columns=id,title";
    const rowIds = () =>
      textLines(source, 60, { state })
        .lines.slice(2)
        .map((line) => Number(line.trim().split(/\s+/)[0]));
    expect(rowIds()).toEqual([3, 1, 4, 2, 5]);
    // Row stops are keyed by row index so focus stays on the same row when sort changes.
    expect(textLines(source, 60, { state }).laid.stops.map((stop) => stop.key)).toEqual([
      "0:row:0",
      "0:row:1",
      "0:row:2",
      "0:row:3",
      "0:row:4",
    ]);
    // In rank order, sortReverse is omitted from stop actions.
    expect(textLines(source, 60, { state }).laid.stops[0]?.actions.sortReverse).toBeUndefined();
    // Sort by id ascending.
    textLines(source, 60, { state }).laid.stops[0]?.actions.sortNext?.();
    expect(rowIds()).toEqual([1, 2, 3, 4, 5]);
    // Reverse -> id descending.
    textLines(source, 60, { state }).laid.stops[0]?.actions.sortReverse?.();
    expect(rowIds()).toEqual([5, 4, 3, 2, 1]);
    // Next -> title ascending.
    textLines(source, 60, { state }).laid.stops[0]?.actions.sortNext?.();
    expect(rowIds()).toEqual([5, 3, 2, 1, 4]);
    // Next -> back to rank order.
    textLines(source, 60, { state }).laid.stops[0]?.actions.sortNext?.();
    expect(rowIds()).toEqual([3, 1, 4, 2, 5]);
  });

  test("desc=yes/no, sort=updated default descending, sort omitted from columns, and invalid attribute fallbacks", () => {
    const timed = [
      ticket(1, "Older", "To do", "unstarted", { updated: "2026-11-20T10:00:00.000Z" }),
      ticket(2, "Newer", "Done", "complete", { updated: "2026-11-23T10:00:00.000Z" }),
      ticket(3, "Middle", "In progress", "started", { updated: "2026-11-21T10:00:00.000Z" }),
    ];
    const idsOf = (source: string) =>
      textLines(source, 80, { data: dataFor(timed) })
        .lines.slice(2)
        .map((line) => Number(line.trim().split(/\s+/)[0]));

    // sort=updated defaults to descending (newest first); desc=no flips to ascending.
    expect(idsOf("::ticket-table columns=id,title sort=updated")).toEqual([2, 3, 1]);
    expect(idsOf("::ticket-table columns=id,title sort=updated desc=no")).toEqual([1, 3, 2]);
    expect(idsOf("::ticket-table columns=id,title sort=id desc=yes")).toEqual([3, 2, 1]);

    // sort=<col> still sorts even when that column is omitted from columns=.
    expect(idsOf("::ticket-table columns=id,title sort=status")).toEqual([1, 3, 2]);

    // Invalid attributes fall back gracefully (default columns, rank order, no limit).
    const fallback = textLines("::ticket-table columns=nope sort=rank desc=maybe limit=0", 80, {
      data: dataFor(timed),
    });
    expect(fallback.lines[0]).toContain("#");
    expect(fallback.lines[0]).toContain("Title");
    expect(fallback.lines[0]).toContain("Updated");
    expect(fallback.lines.slice(2).map((line) => Number(line.trim().split(/\s+/)[0]))).toEqual([
      1, 2, 3,
    ]);
  });

  test("strips escape sequences from title, status, tags and assignee", () => {
    const hostile = [
      ticket(1, "\x1b[31mRed\x1b[0m title", "\x1b]52;c;xx\x07To do", "unstarted", {
        tags: ["\x1b[32mdocs\x1b[0m"],
        assignee: "\x1b[33mada\x1b[0m",
      }),
    ];
    const { lines } = textLines("::ticket-table columns=id,title,status,tags,assignee", 80, {
      data: dataFor(hostile, []),
    });
    const joined = lines.join("\n");
    expect(joined).not.toContain("\x1b");
    expect(joined).toContain("Red title");
    expect(joined).toContain("To do");
    expect(joined).toContain("docs");
    expect(joined).toContain("ada");
  });

  test("omits act/click when openTicket is absent while keeping sort actions on tables", () => {
    const { openTicket: _, ...withoutOpen } = dataFor();
    expect(textLines("::ticket-list", 80, { data: withoutOpen }).laid.stops).toEqual([]);
    const tableStops = textLines("::ticket-table", 80, { data: withoutOpen }).laid.stops;
    expect(tableStops).toHaveLength(5);
    expect(tableStops[0]?.actions.act).toBeUndefined();
    expect(tableStops[0]?.actions.click).toBeUndefined();
    expect(tableStops[0]?.actions.sortNext).toBeDefined();
  });

  test("says No tickets when none matches", () => {
    expect(textLines("::ticket-table assignee=nobody").lines).toEqual(["No tickets"]);
  });
});

describe("narrow widths", () => {
  test("every line of ticket-list, ticket-table and progress fits from 1 to 30 columns", () => {
    const sources = [
      "::ticket-list limit=2",
      "::ticket-table sort=status limit=2",
      "::progress",
      "::ticket-list tag=none",
    ];
    for (const source of sources) {
      for (let width = 1; width <= 30; width++) {
        const { laid } = textLines(source, width);
        for (const line of laid.lines) {
          expect(runsWidth(line.runs)).toBeLessThanOrEqual(width);
        }
      }
    }
  });
});

describe("::progress", () => {
  test("counts tickets in the complete category and draws a bar with N of M done", () => {
    const { laid, lines } = textLines("::progress", 60);
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain("2 of 5 done");
    expect(lines[0]).toContain("█");
    expect(lines[0]).toContain("░");
    expect(laid.stops).toEqual([]);
  });

  test("respects filters and says No tickets when none matches", () => {
    expect(textLines("::progress tag=docs", 60).lines[0]).toContain("1 of 3 done");
    expect(textLines("::progress tag=none", 60).lines).toEqual(["No tickets"]);
  });
});
