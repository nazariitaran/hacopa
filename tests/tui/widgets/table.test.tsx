import { describe, expect, test } from "bun:test";
import { TextAttributes } from "@opentui/core";
import { useState } from "react";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { type Column, Table, type TableSort } from "../../../src/tui/widgets/table.tsx";
import { mountPerTest, step, wheelBurst } from "../render.ts";
import { CURSOR, cellOf, charAt, columnOf, inKit, lines, lineWith, rowOf } from "./helpers.tsx";

const mount = mountPerTest();

const PAGE_UP = "\x1b[5~";
const PAGE_DOWN = "\x1b[6~";

interface Ticket {
  id: number;
  title: string;
  owner: string;
  status: string;
}

const COLUMNS: readonly Column<Ticket>[] = [
  { id: "id", title: "Id", value: (t) => String(t.id), width: 4, align: "right" },
  { id: "title", title: "Title", value: (t) => t.title, minWidth: 6 },
  { id: "owner", title: "Owner", value: (t) => t.owner },
  { id: "status", title: "Status", value: (t) => t.status, width: 8, sortable: false },
];

const TICKETS: Ticket[] = Array.from({ length: 40 }, (_, i) => ({
  id: i + 1,
  title: `ticket ${i + 1}`,
  owner: "ann",
  status: "open",
}));

interface Seen {
  cursor: RowKey | undefined;
  sorts: string[];
  focusRequests: number;
}

function TableUnderTest(props: {
  rows?: readonly Ticket[];
  seen: Seen;
  focused?: boolean;
  sort?: TableSort;
  width?: number;
}) {
  const { seen } = props;
  const [cursor, setCursor] = useState<RowKey | undefined>(seen.cursor);
  return (
    <box height={10} width={props.width ?? 60} flexDirection="column">
      <Table
        rows={props.rows ?? TICKETS}
        rowKey={(t) => t.id}
        columns={COLUMNS}
        cursor={cursor}
        onCursorChange={(key) => {
          seen.cursor = key;
          setCursor(key);
        }}
        onSortRequest={(column) => seen.sorts.push(column)}
        focused={props.focused ?? true}
        onFocusRequest={() => {
          seen.focusRequests++;
        }}
        {...(props.sort === undefined ? {} : { sort: props.sort })}
      />
    </box>
  );
}

async function mountTable(props: Omit<Parameters<typeof TableUnderTest>[0], "seen"> = {}) {
  const seen: Seen = { cursor: undefined, sorts: [], focusRequests: 0 };
  const setup = await mount(inKit(<TableUnderTest seen={seen} {...props} />), {
    width: 70,
    height: 14,
  });
  await step(setup);
  return { setup, seen };
}

describe("a table", () => {
  test("draws a header and the rows on screen, each column under its title", async () => {
    const { setup } = await mountTable();
    const frame = setup.captureCharFrame();
    const header = lines(frame)[0] ?? "";
    expect(header).toMatch(/^ {4}Id Title +Owner +Status/);
    const row = lineWith(frame, "ticket 1 ");
    expect(row).toStartWith(`${CURSOR}    1 ticket 1`);
    expect(columnOf(row, "ann")).toBe(columnOf(header, "Owner"));
    expect(columnOf(row, "open")).toBe(columnOf(header, "Status"));
    expect(frame).toContain("ticket 9");
    expect(frame).not.toContain("ticket 10");
  });

  test("draws the header's titles in bold and the rows without", async () => {
    const { setup } = await mountTable();
    const boldText = (row: number) =>
      (setup.captureSpans().lines[row]?.spans ?? [])
        .filter((span) => (span.attributes & TextAttributes.BOLD) !== 0)
        .map((span) => span.text.trim())
        .filter((text) => text !== "");
    expect(boldText(0)).toEqual(["Id", "Title", "Owner", "Status"]);
    expect(boldText(rowOf(setup.captureCharFrame(), "ticket 2 "))).toEqual([]);
  });

  test("flexible columns share the free width over their least widths; fixed ones keep theirs", async () => {
    const { setup } = await mountTable({ width: 40 });
    const header = lines(setup.captureCharFrame())[0] ?? "";
    // 40 cells less the scrollbar, the cell before it, the gutter, three gaps and the fixed columns
    // leave 21: the title gets its 6 and the owner its 1, and each half of the 14 left.
    expect(columnOf(header, "Id")).toBe(4);
    expect(columnOf(header, "Title")).toBe(7);
    expect(columnOf(header, "Owner")).toBe(7 + 13 + 1);
    expect(columnOf(header, "Status")).toBe(21 + 8 + 1);
  });

  test("a row of CJK text and emoji leaves the next column where it belongs", async () => {
    const rows: Ticket[] = [
      { id: 1, title: "日本語のタイトルはとても長い", owner: "👩‍💻".repeat(9), status: "café" },
      { id: 2, title: "日本語", owner: "café 👩‍💻", status: "café" },
      { id: 3, title: "plain", owner: "ann", status: "open" },
    ];
    const { setup } = await mountTable({ rows, width: 50 });
    const frame = setup.captureCharFrame();
    const header = lines(frame)[0] ?? "";
    const owner = columnOf(header, "Owner");
    const status = columnOf(header, "Status");
    const first = lineWith(frame, "日本語の");
    expect(columnOf(first, "…")).toBeLessThan(owner);
    expect(columnOf(first, "👩‍💻")).toBe(owner);
    expect(columnOf(first, "…", owner)).toBeLessThan(status);
    expect(columnOf(first, "café")).toBe(status);
    const second = lineWith(frame, "日本語 ");
    expect(columnOf(second, "café 👩‍💻")).toBe(owner);
    expect(columnOf(second, "café", owner + 1)).toBe(status);
    expect(columnOf(lineWith(frame, "plain"), "open")).toBe(status);
  });

  test("keys move the cursor and scroll it into view", async () => {
    const { setup, seen } = await mountTable();
    const press = (key: string) => step(setup, () => setup.mockInput.pressKey(key));
    await step(setup, () => setup.mockInput.pressArrow("down"));
    expect(seen.cursor).toBe(2);
    await step(setup, () => setup.mockInput.pressArrow("up"));
    expect(seen.cursor).toBe(1);
    await press(PAGE_DOWN);
    expect(seen.cursor).toBe(10);
    expect(rowOf(setup.captureCharFrame(), "ticket 10")).toBe(9);
    await press(PAGE_UP);
    expect(seen.cursor).toBe(1);
    await press("END");
    expect(seen.cursor).toBe(40);
    expect(rowOf(setup.captureCharFrame(), "ticket 40")).toBe(9);
    await press("HOME");
    expect(seen.cursor).toBe(1);
    expect(rowOf(setup.captureCharFrame(), "ticket 1 ")).toBe(1);
  });

  test("a click on a row moves the cursor; a click on a header asks for a sort", async () => {
    const { setup, seen } = await mountTable({ focused: false });
    const third = cellOf(setup, "ticket 3 ");
    await step(setup, () => setup.mockMouse.click(third.x, third.y));
    expect(seen.cursor).toBe(3);
    expect(seen.focusRequests).toBe(1);
    const header = lines(setup.captureCharFrame())[0] ?? "";
    await step(setup, () => setup.mockMouse.click(columnOf(header, "Owner") + 1, 0));
    await step(setup, () => setup.mockMouse.click(columnOf(header, "Id"), 0));
    await step(setup, () => setup.mockMouse.click(columnOf(header, "Status") + 1, 0));
    expect(seen.sorts).toEqual(["owner", "id"]);
  });

  test("the sorted column carries the mark of its direction", async () => {
    const up = await mountTable({ sort: { column: "title", direction: "ascending" } });
    expect(lines(up.setup.captureCharFrame())[0]).toMatch(/Title +↑ Owner/);
    const down = await mountTable({ sort: { column: "owner", direction: "descending" } });
    expect(lines(down.setup.captureCharFrame())[0]).toMatch(/Owner +↓ Status/);
  });

  test("the wheel scrolls the rows and leaves the cursor", async () => {
    const { setup, seen } = await mountTable();
    let frame = await step(setup, () => setup.mockMouse.scroll(10, 4, "down"));
    expect(rowOf(frame, "ticket 2")).toBe(1);
    expect(seen.cursor).toBeUndefined();
    frame = await step(setup, () => setup.mockMouse.scroll(10, 4, "up"));
    expect(rowOf(frame, "ticket 1 ")).toBe(1);
  });

  test("wheel events that arrive in one write each scroll a row", async () => {
    const { setup } = await mountTable();
    expect(rowOf(await wheelBurst(setup, 10, 4, "down", 10), "ticket 11")).toBe(1);
    expect(rowOf(await wheelBurst(setup, 10, 4, "up", 7), "ticket 4")).toBe(1);
  });

  test("in a narrow pane the header is clipped to the table, short of the scrollbar and border", async () => {
    const setup = await mount(
      inKit(
        <box width={17} height={6}>
          <Table
            title="Narrow"
            rows={TICKETS}
            rowKey={(t) => t.id}
            columns={COLUMNS}
            sort={{ column: "status", direction: "ascending" }}
            cursor={undefined}
            onCursorChange={() => {}}
          />
        </box>,
      ),
      { width: 30 },
    );
    const frame = setup.captureCharFrame().split("\n");
    expect(frame[1]?.slice(0, 17)).toMatch(/^│ {4}Id Title {2}[▀█▄]│$/);
    expect(frame[2]?.slice(0, 17)).toMatch(new RegExp(`^│${CURSOR} {4}1 ticke… [▀█▄ ]│$`));
    expect(frame[1]?.slice(17).trim()).toBe("");
  });

  test("the last column ends one cell before the scrollbar, or before the edge where there is none", async () => {
    const columns: Column<Ticket>[] = [
      { id: "title", title: "Title", value: (t) => t.title, minWidth: 4 },
      { id: "id", title: "Id", value: (t) => String(t.id), width: 4, align: "right" },
    ];
    const at = async (rows: readonly Ticket[]) => {
      const setup = await mount(
        inKit(
          <box width={20} height={4}>
            <Table
              rows={rows}
              rowKey={(t) => t.id}
              columns={columns}
              cursor={undefined}
              onCursorChange={() => {}}
            />
          </box>,
        ),
      );
      return lines(setup.captureCharFrame()).slice(0, 2);
    };
    const [header = "", first = ""] = await at(TICKETS);
    expect([charAt(header, 17), charAt(first, 17)]).toEqual(["d", "1"]);
    expect([charAt(header, 18).trim(), charAt(first, 18).trim()]).toEqual(["", ""]);
    expect(charAt(header, 19)).toMatch(/^[▀█▄]$/);
    const [bare = "", only = ""] = await at(TICKETS.slice(0, 1));
    expect([charAt(bare, 18), charAt(only, 18)]).toEqual(["d", "1"]);
    expect((charAt(bare, 19) + charAt(only, 19)).trim()).toBe("");
  });

  test("a sort mark wider than its column gives up its space and stays inside it", async () => {
    const columns: Column<Ticket>[] = [
      { id: "flag", title: "F", value: () => "x", width: 1 },
      { id: "title", title: "Title", value: (t) => t.title, width: 10 },
    ];
    const setup = await mount(
      inKit(
        <box width={30} height={6}>
          <Table
            rows={TICKETS}
            rowKey={(t) => t.id}
            columns={columns}
            sort={{ column: "flag", direction: "descending" }}
            cursor={undefined}
            onCursorChange={() => {}}
          />
        </box>,
      ),
    );
    const frame = lines(setup.captureCharFrame());
    expect(frame[0]).toStartWith("  ↓ Title");
    expect(columnOf(frame[1] ?? "", "ticket 1")).toBe(4);
  });

  test("columns with `shrinkTo` give up their cells above it in one proportion, then the row is clipped", async () => {
    interface File {
      id: number;
      name: string;
      note: string;
      size: string;
    }
    const columns: Column<File>[] = [
      { id: "id", title: "Id", value: (f) => String(f.id), width: 3, align: "right" },
      { id: "name", title: "Name", value: (f) => f.name, width: 10, shrinkTo: 4 },
      { id: "note", title: "Note", value: (f) => f.note, minWidth: 8, shrinkTo: 4 },
      { id: "size", title: "Bytes", value: (f) => f.size, width: 6, align: "right" },
    ];
    const files: File[] = [
      { id: 1, name: "a long file name", note: "a long note", size: "123456" },
    ];
    const at = async (width: number) => {
      const setup = await mount(
        inKit(
          <box width={width} height={4}>
            <Table
              rows={files}
              rowKey={(f) => f.id}
              columns={columns}
              cursor={undefined}
              onCursorChange={() => {}}
            />
          </box>,
        ),
        { width: 40, height: 6 },
      );
      return lines(setup.captureCharFrame()).slice(0, 2);
    };
    // The gutter, three gaps and the widths the columns start from come to 32 cells, and one more
    // stays free at the right edge.
    expect(await at(37)).toEqual([
      "   Id Name       Note          Bytes",
      `${CURSOR}   1 a long fi… a long note  123456`,
    ]);
    // 5 cells short: Name and Note each give up half of their cells above 4.
    expect(await at(28)).toEqual([
      "   Id Name    Note    Bytes",
      `${CURSOR}   1 a long… a lon… 123456`,
    ]);
    expect(await at(23)).toEqual(["   Id Name Note  Bytes", `${CURSOR}   1 a l… a l… 123456`]);
    expect(await at(21)).toEqual(["   Id Name Note  Byt", `${CURSOR}   1 a l… a l… 1234`]);
  });

  test("with no rows, it shows the header and the empty text under the first column", async () => {
    const { setup } = await mountTable({ rows: [] });
    const frame = lines(setup.captureCharFrame());
    expect(frame[0]).toContain("Title");
    expect(frame[1]).toBe("  Nothing to show");
  });
});
