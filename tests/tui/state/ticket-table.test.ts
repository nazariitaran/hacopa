import { afterEach, describe, expect, test } from "bun:test";
import type { StatusCategory, StatusRecord } from "../../../src/core/entities/status.ts";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import {
  filterTickets,
  nextSort,
  reverseSort,
  shortLocalDate,
  shortLocalTime,
  sortByColumn,
  sortTickets,
  TABLE_COLUMNS,
  type TicketTableSort,
  tableCount,
  tableRows,
  tableSelection,
} from "../../../src/tui/state/ticket-table.ts";
import { closeHandles, loadedApp } from "./helpers.ts";

// "Done" before "In progress" in status order, so the alphabet would put them the other way.
const STATUSES: readonly StatusRecord[] = [
  ["Backlog", "backlog"],
  ["To do", "unstarted"],
  ["Done", "complete"],
  ["In progress", "started"],
].map(([name, category], position) => ({
  id: position + 1,
  name: name ?? "",
  category: category as StatusCategory,
  position,
  isStarting: name === "To do",
  isFixed: name === "Backlog",
}));

function ticket(id: number, fields: Partial<TicketRecord> = {}): TicketRecord {
  return {
    id,
    title: `Ticket ${id}`,
    description: null,
    status: "To do",
    category: "unstarted",
    tags: [],
    assignee: null,
    milestone: null,
    dependsOn: [],
    created: "2026-01-01T00:00:00.000Z",
    updated: "2026-01-01T00:00:00.000Z",
    etag: "aaaaaa",
    ...fields,
  };
}

// In rank order, which is not id order.
const TICKETS: readonly TicketRecord[] = [
  ticket(10, {
    title: "parser",
    status: "In progress",
    tags: ["cli", "bug"],
    assignee: "Ada",
    updated: "2026-03-01T10:00:00.000Z",
  }),
  ticket(9, { title: "Board", status: "done", tags: ["tui"], updated: "2026-03-01T09:00:00.000Z" }),
  ticket(2, { title: "apple", status: "Backlog", assignee: "grace" }),
  ticket(30, { title: "Zebra", status: "To do", tags: ["Docs"], assignee: "ada" }),
  ticket(4, { title: "board", status: "To do", updated: "2026-03-02T00:00:00.000Z" }),
];

const DATA = { tickets: TICKETS, statuses: STATUSES, milestones: [] };

function ids(tickets: readonly TicketRecord[]): number[] {
  return tickets.map((each) => each.id);
}

function sorted(column: TicketTableSort["column"], direction: TicketTableSort["direction"]) {
  return ids(sortTickets(TICKETS, STATUSES, { column, direction }));
}

describe("the sort", () => {
  test("with none, the tickets stay in rank order", () => {
    expect(ids(sortTickets(TICKETS, STATUSES, null))).toEqual(ids(TICKETS));
  });

  test("by id is numeric", () => {
    expect(sorted("id", "ascending")).toEqual([2, 4, 9, 10, 30]);
    expect(sorted("id", "descending")).toEqual([30, 10, 9, 4, 2]);
  });

  test("by status follows the statuses' order, names ignoring case; ties keep rank order", () => {
    expect(sorted("status", "ascending")).toEqual([2, 30, 4, 9, 10]);
    expect(sorted("status", "descending")).toEqual([10, 9, 30, 4, 2]);
  });

  test("by title ignores case; ties keep rank order", () => {
    expect(sorted("title", "ascending")).toEqual([2, 9, 4, 10, 30]);
    expect(sorted("title", "descending")).toEqual([30, 10, 9, 4, 2]);
  });

  test("by updated is by time", () => {
    expect(sorted("updated", "descending")).toEqual([4, 10, 9, 2, 30]);
    expect(sorted("updated", "ascending")).toEqual([2, 30, 9, 10, 4]);
  });

  test("by tags or assignee ignores case, and a ticket with none comes last either way round", () => {
    expect(sorted("tags", "ascending")).toEqual([10, 30, 9, 2, 4]);
    expect(sorted("tags", "descending")).toEqual([9, 30, 10, 2, 4]);
    expect(sorted("assignee", "ascending")).toEqual([10, 30, 2, 9, 4]);
    expect(sorted("assignee", "descending")).toEqual([2, 10, 30, 9, 4]);
  });

  test("a status the statuses do not hold sorts after them", () => {
    const odd = [ticket(1, { status: "Gone" }), ticket(2, { status: "Backlog" })];
    expect(ids(sortTickets(odd, STATUSES, { column: "status", direction: "ascending" }))).toEqual([
      2, 1,
    ]);
  });
});

describe("choosing the sort", () => {
  test("a header click sorts another column in its first direction and turns the sorted one round", () => {
    expect(sortByColumn(null, "title")).toEqual({ column: "title", direction: "ascending" });
    expect(sortByColumn(null, "updated")).toEqual({ column: "updated", direction: "descending" });
    const byTitle = sortByColumn(null, "title");
    expect(sortByColumn(byTitle, "title")).toEqual({ column: "title", direction: "descending" });
    expect(sortByColumn(sortByColumn(byTitle, "title"), "title")).toEqual(byTitle);
    expect(sortByColumn(byTitle, "status")).toEqual({ column: "status", direction: "ascending" });
  });

  test("the sort key steps through the columns in order, then back to rank order", () => {
    const seen: (TicketTableSort | null)[] = [];
    let sort: TicketTableSort | null = null;
    for (let turn = 0; turn <= TABLE_COLUMNS.length; turn++) {
      sort = nextSort(sort);
      seen.push(sort);
    }
    expect(seen).toEqual([
      { column: "id", direction: "ascending" },
      { column: "title", direction: "ascending" },
      { column: "status", direction: "ascending" },
      { column: "milestone", direction: "ascending" },
      { column: "tags", direction: "ascending" },
      { column: "assignee", direction: "ascending" },
      { column: "updated", direction: "descending" },
      null,
    ]);
  });

  test("the sort key steps through only the visible columns when given a subset", () => {
    const shown = ["id", "title", "status", "updated"] as const;
    const seen: (TicketTableSort | null)[] = [];
    let sort: TicketTableSort | null = null;
    for (let turn = 0; turn <= shown.length; turn++) {
      sort = nextSort(sort, shown);
      seen.push(sort);
    }
    expect(seen).toEqual([
      { column: "id", direction: "ascending" },
      { column: "title", direction: "ascending" },
      { column: "status", direction: "ascending" },
      { column: "updated", direction: "descending" },
      null,
    ]);
  });

  test("reverse turns the sort round, and leaves rank order as it is", () => {
    expect(reverseSort(null)).toBeNull();
    expect(reverseSort({ column: "updated", direction: "descending" })).toEqual({
      column: "updated",
      direction: "ascending",
    });
  });
});

describe("the filter", () => {
  test("an empty or blank filter keeps every ticket", () => {
    expect(ids(filterTickets(TICKETS, TICKETS, ""))).toEqual(ids(TICKETS));
    expect(ids(filterTickets(TICKETS, TICKETS, "   "))).toEqual(ids(TICKETS));
  });

  test("a word matches part of the id, the title, a tag or the assignee, ignoring case", () => {
    expect(ids(filterTickets(TICKETS, TICKETS, "BOAR"))).toEqual([9, 4]);
    expect(ids(filterTickets(TICKETS, TICKETS, "docs"))).toEqual([30]);
    expect(ids(filterTickets(TICKETS, TICKETS, "ADA"))).toEqual([10, 30]);
    expect(ids(filterTickets(TICKETS, TICKETS, "30"))).toEqual([30]);
    expect(ids(filterTickets(TICKETS, TICKETS, "#30"))).toEqual([30]);
  });

  test("every word must match, each in any of those fields", () => {
    expect(ids(filterTickets(TICKETS, TICKETS, "ada cli"))).toEqual([10]);
    expect(ids(filterTickets(TICKETS, TICKETS, "#10 ada"))).toEqual([10]);
    expect(ids(filterTickets(TICKETS, TICKETS, "  ada   zeb "))).toEqual([30]);
    expect(ids(filterTickets(TICKETS, TICKETS, "ada tui"))).toEqual([]);
  });

  test("a word does not match across two of them, nor the status or the description", () => {
    expect(ids(filterTickets(TICKETS, TICKETS, "bugada"))).toEqual([]);
    expect(ids(filterTickets(TICKETS, TICKETS, "progress"))).toEqual([]);
  });

  test("keeps the list's order", () => {
    const list = [...TICKETS].reverse();
    expect(ids(filterTickets(list, TICKETS, "board"))).toEqual([4, 9]);
  });
});

describe("the selection under the table", () => {
  const rows = (filter: string) => ({
    rows: tableRows(DATA, { sort: null, backlogSort: null, filter }),
    tickets: TICKETS,
  });

  test("stays while the ticket under the cursor is still a row", () => {
    expect(tableSelection(rows(""), rows("a"), 2)).toBe(2);
    expect(tableSelection(rows("zzz"), rows(""), 2)).toBe(2);
  });

  test("moves to the first row when the ticket under the cursor is no longer one", () => {
    expect(tableSelection(rows(""), rows("ada"), 2)).toBe(10);
    // With no selection the cursor is on the first row, which stays while it is shown.
    expect(tableSelection(rows(""), rows("ada"), null)).toBeNull();
    expect(tableSelection(rows(""), rows("zeb"), null)).toBe(30);
  });

  test("stays with no row shown, and when the ticket is gone", () => {
    expect(tableSelection(rows(""), rows("zzz"), 2)).toBe(2);
    const without = TICKETS.filter((ticket) => ticket.id !== 2);
    const after = {
      rows: tableRows({ ...DATA, tickets: without }, { sort: null, backlogSort: null, filter: "" }),
      tickets: without,
    };
    expect(tableSelection(rows(""), after, 2)).toBe(2);
  });
});

describe("the table in the app state", () => {
  afterEach(closeHandles);

  test("a refresh and a load of the open project keep the sort and the filter; another project starts afresh", async () => {
    const { app, handle } = await loadedApp(3);
    const sort: TicketTableSort = { column: "title", direction: "descending" };
    app.actions.sortTicketTable(sort);
    app.actions.filterTicketTable("ticket");
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState().ticketTable).toEqual({ sort, backlogSort: null, filter: "ticket" });
    expect(await app.actions.load(handle)).toBe(true);
    expect(app.getState().ticketTable).toEqual({ sort, backlogSort: null, filter: "ticket" });

    const other = await loadedApp(2);
    expect(await app.actions.load(other.handle)).toBe(true);
    expect(app.getState().ticketTable).toEqual({ sort: null, backlogSort: null, filter: "" });
  });

  test("a filter that shows no row, then none, keeps the selection", async () => {
    const { app } = await loadedApp(3);
    const [, second] = app.getState().project?.tickets ?? [];
    app.actions.selectTicket(second?.id ?? -1);
    for (const filter of ["z", "zz", "z", ""]) {
      app.actions.filterTicketTable(filter);
      expect(app.getState().ticketsPage.selected).toBe(second?.id ?? -1);
    }
  });
});

describe("the rows", () => {
  test("are the sorted tickets the filter matches", () => {
    const rows = tableRows(DATA, {
      sort: { column: "id", direction: "ascending" },
      backlogSort: null,
      filter: "a",
    });
    expect(ids(rows)).toEqual([2, 4, 9, 10, 30]);
    const fewer = tableRows(DATA, {
      sort: { column: "id", direction: "descending" },
      backlogSort: null,
      filter: "ada",
    });
    expect(ids(fewer)).toEqual([30, 10]);
  });

  test("the unfiltered rows asked for in between leave the filtered ones as they were", () => {
    const filtered = ids(tableRows(DATA, { sort: null, backlogSort: null, filter: "ada" }));
    expect(ids(tableRows(DATA, { sort: null, backlogSort: null, filter: "" }))).toEqual(
      ids(TICKETS),
    );
    expect(ids(tableRows(DATA, { sort: null, backlogSort: null, filter: "ada" }))).toEqual(
      filtered,
    );
  });
});

describe("the filter's matches", () => {
  test("are the same however the filter is spaced or cased", () => {
    expect(ids(filterTickets(TICKETS, TICKETS, " ada "))).toEqual(
      ids(filterTickets(TICKETS, TICKETS, "ada")),
    );
    expect(ids(filterTickets(TICKETS, TICKETS, "ADA  CLI"))).toEqual(
      ids(filterTickets(TICKETS, TICKETS, "ada cli")),
    );
  });
});

test("a date shows in local time as YYYY-MM-DD", () => {
  const time = new Date(2026, 10, 23, 14, 5, 59);
  expect(shortLocalDate(time.toISOString())).toBe("2026-11-23");
  expect(shortLocalDate(new Date(2026, 0, 2, 3, 4).toISOString())).toBe("2026-01-02");
  expect(shortLocalDate("not-a-date")).toBe("");
});

test("a time shows in local time to the minute", () => {
  const time = new Date(2026, 10, 23, 14, 5, 59);
  expect(shortLocalTime(time.toISOString())).toBe("2026-11-23 14:05");
  expect(shortLocalTime(new Date(2026, 0, 2, 3, 4).toISOString())).toBe("2026-01-02 03:04");
});

test("the count says how many of the tickets show", () => {
  expect(tableCount(40, 40)).toBe("40 tickets");
  expect(tableCount(12, 40)).toBe("12 of 40 tickets");
  expect(tableCount(1, 1)).toBe("1 ticket");
  expect(tableCount(0, 1)).toBe("0 of 1 ticket");
});
