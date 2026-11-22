// Shows the widget kit in a named theme, for checking it by hand in each terminal.
// Usage: bun scripts/widget-gallery.tsx [theme] [unicode|nerd-font]
// Tab moves focus between the widgets, a click focuses one; q or ctrl+c quits. It reads no settings
// and writes nothing; no widget here copies or pastes.
import { writeSync } from "node:fs";
import { createCliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { ICON_SETS, ICONS, type IconSet } from "../src/core/icons.ts";
import type { StatusCategory } from "../src/core/status.ts";
import { findTheme, THEME_NAMES } from "../src/core/themes/registry.ts";
import { STATUS_TOKENS } from "../src/core/themes/tokens.ts";
import { APP_COMMANDS } from "../src/tui/commands/app-commands.ts";
import { Footer } from "../src/tui/commands/footer.tsx";
import { createKeymap } from "../src/tui/commands/keymap.ts";
import { CommandsProvider, useCommandLayer } from "../src/tui/commands/layers.tsx";
import { type CommandSpec, createCommandRegistry } from "../src/tui/commands/registry.ts";
import { systemClipboard } from "../src/tui/editing/clipboard.ts";
import { createLookStore, LookProvider, rendererColours, useColours } from "../src/tui/theme.tsx";
import { List } from "../src/tui/widgets/list.tsx";
import type { RowKey } from "../src/tui/widgets/rows.tsx";
import { type Column, Table, type TableSort } from "../src/tui/widgets/table.tsx";
import { Line } from "../src/tui/widgets/text.tsx";
import { Tree, type TreeNode } from "../src/tui/widgets/tree.tsx";

/** A title as hostile stored content could hold it: an OSC 52 clipboard write and a colour change. */
export const HOSTILE_TITLE = "\x1b]52;c;aGFja2Vk\x07Clipboard\x1b[31mRed\x1b[0m list";

const SAMPLES = [
  "日本語のチケットのタイトルはとても長くて切られます",
  "👩‍💻 pairing on the 👩‍💻 widget kit",
  "café, with the accent composed",
  "café, with the accent decomposed",
  "A long ticket title that goes on and on past the edge of the list so the kit cuts it at the end",
  "\x1b]52;c;aGFja2Vk\x07Clipboard write\x1b[31m in red\x1b[0m, stripped",
];

export const LIST_ITEMS: readonly string[] = [
  ...SAMPLES,
  ...Array.from({ length: 60 }, (_, i) => `Item ${i + 1}`),
];

export const TREE_NODES: readonly TreeNode[] = [
  { key: "hacopa", depth: 0, label: "hacopa" },
  { key: "m1", depth: 1, label: "Milestone 1: core, storage and CLI" },
  { key: "m1.1", depth: 2, label: "The registry and hacopa init" },
  { key: "m1.2", depth: 2, label: "SQLite schema with a version stamp" },
  { key: "m2", depth: 1, label: "Milestone 2: TUI shell" },
  { key: "m2.1", depth: 2, label: "Widget kit: list, tree, table" },
  { key: "m2.1.1", depth: 3, label: "日本語のノード" },
  { key: "m2.1.2", depth: 3, label: "👩‍💻 an emoji node" },
  { key: "m2.2", depth: 2, label: "Help overlay and command palette" },
  { key: "docs", depth: 0, label: "docs" },
  { key: "docs.1", depth: 1, label: "v0.1-approach.md" },
  { key: "docs.2", depth: 1, label: "v0.1-plan.md" },
  ...Array.from({ length: 20 }, (_, i) => ({
    key: `more${i}`,
    depth: 0,
    label: `Folder ${i + 1}`,
  })),
];

interface Row {
  readonly id: number;
  readonly title: string;
  readonly status: StatusCategory;
  readonly assignee: string;
}

const STATUSES: readonly StatusCategory[] = ["backlog", "unstarted", "started", "complete"];
const ASSIGNEES = ["ann", "bo", "日本語", "👩‍💻 dev", "café"];

export const TABLE_ROWS: readonly Row[] = Array.from({ length: 4000 }, (_, i) => ({
  id: i + 1,
  title: SAMPLES[i % 9] ?? `Ticket number ${i + 1}`,
  status: STATUSES[i % 4] as StatusCategory,
  assignee: ASSIGNEES[i % 5] as string,
}));

export const TABLE_COLUMNS: readonly Column<Row>[] = [
  { id: "id", title: "Id", value: (row) => String(row.id), width: 5, align: "right" },
  { id: "title", title: "Title", value: (row) => row.title, minWidth: 12 },
  {
    id: "status",
    title: "Status",
    value: (row) => row.status,
    width: 10,
    tone: (row) => STATUS_TOKENS[row.status],
  },
  { id: "assignee", title: "Assignee", value: (row) => row.assignee, minWidth: 8 },
];

function compareRows(sort: TableSort): (a: Row, b: Row) => number {
  const direction = sort.direction === "ascending" ? 1 : -1;
  return (a, b) => {
    const key = sort.column as keyof Row;
    const left = a[key];
    const right = b[key];
    const order =
      typeof left === "number"
        ? left - (right as number)
        : String(left).localeCompare(String(right));
    return order * direction;
  };
}

export const WIDGETS = ["list", "tree", "table"] as const;
export type GalleryWidget = (typeof WIDGETS)[number];

/** Which widget has focus, outside React so a command can move it. */
export interface GalleryFocus {
  get(): GalleryWidget;
  set(widget: GalleryWidget): void;
  next(): void;
  subscribe(listener: () => void): () => void;
}

export function createGalleryFocus(initial: GalleryWidget = "list"): GalleryFocus {
  let focused = initial;
  const listeners = new Set<() => void>();
  const set = (widget: GalleryWidget) => {
    focused = widget;
    for (const listener of [...listeners]) listener();
  };
  return {
    get: () => focused,
    set,
    next: () => set(WIDGETS[(WIDGETS.indexOf(focused) + 1) % WIDGETS.length] as GalleryWidget),
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export function galleryCommands(focus: GalleryFocus): CommandSpec[] {
  return [
    {
      id: "gallery.next-widget",
      title: "Next widget",
      layer: "page:gallery",
      keys: ["tab"],
      run: () => focus.next(),
    },
  ];
}

export function Gallery({ focus }: { focus: GalleryFocus }) {
  useCommandLayer("page:gallery");
  const colours = useColours();
  const focused = useSyncExternalStore(focus.subscribe, focus.get);
  const [listCursor, setListCursor] = useState<RowKey | undefined>(undefined);
  const [treeCursor, setTreeCursor] = useState<RowKey | undefined>(undefined);
  const [open, setOpen] = useState<ReadonlySet<RowKey>>(new Set(["hacopa", "m2"]));
  const [tableCursor, setTableCursor] = useState<RowKey | undefined>(undefined);
  const [sort, setSort] = useState<TableSort>({ column: "id", direction: "ascending" });
  const rows = useMemo(() => [...TABLE_ROWS].sort(compareRows(sort)), [sort]);

  return (
    <box flexDirection="column" flexGrow={1} backgroundColor={colours.background}>
      <box flexDirection="row" flexGrow={1} flexBasis={0}>
        <List
          title={HOSTILE_TITLE}
          items={LIST_ITEMS}
          itemKey={(item) => item}
          label={(item) => item}
          cursor={listCursor}
          onCursorChange={setListCursor}
          focused={focused === "list"}
          onFocusRequest={() => focus.set("list")}
        />
        <Tree
          title="Tree: right opens, left closes, a click on a mark toggles"
          nodes={TREE_NODES}
          open={open}
          onOpenChange={(key, isOpen) =>
            setOpen((current) => {
              const next = new Set(current);
              if (isOpen) next.add(key);
              else next.delete(key);
              return next;
            })
          }
          cursor={treeCursor}
          onCursorChange={setTreeCursor}
          focused={focused === "tree"}
          onFocusRequest={() => focus.set("tree")}
        />
      </box>
      <box flexDirection="column" flexGrow={1} flexBasis={0}>
        <Table
          title={`Table: ${rows.length.toLocaleString("en")} rows, a click on a header sorts`}
          rows={rows}
          rowKey={(row) => row.id}
          columns={TABLE_COLUMNS}
          sort={sort}
          onSortRequest={(column) =>
            setSort((current) => ({
              column,
              direction:
                current.column === column && current.direction === "ascending"
                  ? "descending"
                  : "ascending",
            }))
          }
          cursor={tableCursor}
          onCursorChange={setTableCursor}
          focused={focused === "table"}
          onFocusRequest={() => focus.set("table")}
          empty="No rows"
        />
      </box>
      <Line fg={colours.mutedText}>Empty list:</Line>
      <box height={1} flexShrink={0} flexDirection="row">
        <List
          items={[]}
          itemKey={(item: string) => item}
          cursor={undefined}
          onCursorChange={() => {}}
          empty="Nothing here"
        />
      </box>
      <Footer />
    </box>
  );
}

const SAVE_TITLE = "\x1b[22;0t";
const RESTORE_TITLE = "\x1b[23;0t";
const ENTER_ALTERNATE = "\x1b[?1049h";

async function main(argv: readonly string[]): Promise<void> {
  const [themeName = "dark", iconName = "unicode"] = argv;
  const theme = findTheme(themeName);
  if (theme === undefined) {
    writeSync(
      2,
      `widget-gallery: no theme "${themeName}"; the themes are ${THEME_NAMES.join(", ")}\n`,
    );
    process.exit(1);
  }
  if (!(ICON_SETS as readonly string[]).includes(iconName)) {
    writeSync(
      2,
      `widget-gallery: no icon set "${iconName}"; the sets are ${ICON_SETS.join(", ")}\n`,
    );
    process.exit(1);
  }
  const look = { theme, icons: ICONS[iconName as IconSet] };
  writeSync(1, SAVE_TITLE + ENTER_ALTERNATE);
  const renderer = await createCliRenderer({
    exitOnCtrlC: false,
    consoleMode: "disabled",
    openConsoleOnError: false,
    autoFocus: false,
    useMouse: true,
    ...rendererColours(look),
  });
  renderer.closed.then(() => {
    writeSync(1, RESTORE_TITLE);
    process.exit(0);
  });
  const focus = createGalleryFocus();
  const keymap = createKeymap(renderer);
  const registry = createCommandRegistry({
    commands: [...APP_COMMANDS, ...galleryCommands(focus)],
    keyBindings: {},
    keymap,
  });
  const context = {
    renderer,
    app: () => undefined,
    quit: () => renderer.destroy(),
    clipboard: systemClipboard(renderer),
  };
  createRoot(renderer).render(
    <KeymapProvider keymap={keymap}>
      <LookProvider store={createLookStore(look, renderer)}>
        <CommandsProvider registry={registry} context={context}>
          <Gallery focus={focus} />
        </CommandsProvider>
      </LookProvider>
    </KeymapProvider>,
  );
}

if (import.meta.main) await main(process.argv.slice(2));
