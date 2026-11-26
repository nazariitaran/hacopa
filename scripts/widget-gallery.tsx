// Shows the widget kit in a named theme, for checking it by hand in each terminal.
// Usage: bun scripts/widget-gallery.tsx [theme] [unicode|nerd-font]
// Tab moves focus between the widgets, a click focuses one; p shows the markdown reader's pages in
// turn and back; q or ctrl+c quits. Inside the form and the dialog, tab moves between their own parts and
// escape leaves them. It reads no settings and writes no file; the form's text fields copy and
// paste through the system clipboard.
import { writeSync } from "node:fs";
import { createCliRenderer } from "@opentui/core";
import { KeymapProvider } from "@opentui/keymap/react";
import { createRoot } from "@opentui/react";
import { useMemo, useState, useSyncExternalStore } from "react";
import { ICON_SETS, ICONS, type IconSet } from "../src/core/icons.ts";
import type { StatusCategory, StatusRecord } from "../src/core/status.ts";
import { type Highlight, syntaxSpans } from "../src/core/syntax.ts";
import { findTheme, THEME_NAMES } from "../src/core/themes/registry.ts";
import { STATUS_TOKENS } from "../src/core/themes/tokens.ts";
import type { TicketRecord } from "../src/core/ticket.ts";
import { APP_COMMANDS } from "../src/tui/commands/app-commands.ts";
import { Footer } from "../src/tui/commands/footer.tsx";
import { createKeymap } from "../src/tui/commands/keymap.ts";
import { CommandsProvider, useCommandLayer } from "../src/tui/commands/layers.tsx";
import { type CommandSpec, createCommandRegistry } from "../src/tui/commands/registry.ts";
import { systemClipboard } from "../src/tui/editing/clipboard.ts";
import { AppSlotProvider, createAppSlot } from "../src/tui/shell/app-slot.tsx";
import { createLookStore, LookProvider, rendererColours, useColours } from "../src/tui/theme.tsx";
import { Button } from "../src/tui/widgets/button.tsx";
import { Checkbox } from "../src/tui/widgets/checkbox.tsx";
import { Dialog } from "../src/tui/widgets/dialog.tsx";
import { Form, type FormField, type FormValues } from "../src/tui/widgets/form.tsx";
import { List } from "../src/tui/widgets/list.tsx";
import type { CodeHighlighter } from "../src/tui/widgets/markdown/highlighter.ts";
import { HighlighterProvider } from "../src/tui/widgets/markdown/highlighter-context.tsx";
import { Reader } from "../src/tui/widgets/markdown/reader.tsx";
import type { ReaderData } from "../src/tui/widgets/markdown/runs.ts";
import type { RowKey } from "../src/tui/widgets/rows.tsx";
import { Select } from "../src/tui/widgets/select.tsx";
import { type Column, Table, type TableSort } from "../src/tui/widgets/table.tsx";
import { Tabs } from "../src/tui/widgets/tabs.tsx";
import { Line, Text } from "../src/tui/widgets/text.tsx";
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

const STATUS_OPTIONS = ["Backlog", "To do", "Doing", "Done"].map((label) => ({
  value: label,
  label,
}));

export const THEME_OPTIONS = THEME_NAMES.map((name) => ({ value: name, label: name }));

export const FORM_FIELDS: readonly FormField[] = [
  { kind: "text", key: "title", label: "Title", placeholder: "What needs doing" },
  { kind: "textarea", key: "description", label: "Description", height: 2 },
  { kind: "select", key: "status", label: "Status", options: STATUS_OPTIONS },
  { kind: "checkbox", key: "urgent", label: "Urgent" },
  {
    kind: "picker",
    key: "owner",
    label: "Owner",
    describe: (value) => (value === "" ? "nobody" : value),
    onOpen: (value, change) => change(OWNERS[(OWNERS.indexOf(value) + 1) % OWNERS.length] ?? ""),
  },
];

const OWNERS = ["", "ada", "grace", "linus"];

const FORM_OPENED: FormValues = {
  title: "",
  description: "",
  status: "Backlog",
  urgent: false,
  owner: "",
};

export const DIALOG_BUTTONS = [
  { key: "overwrite", label: "Overwrite" },
  { key: "reload", label: "Reload" },
  { key: "keep", label: "Keep editing" },
];

/** The gallery's TypeScript block, and the highlights OpenTUI's client gives for it. */
export const GALLERY_CODE = [
  "// The lines of a page, counted",
  "export function count(text: string): number {",
  '  return text.length > 0 ? text.split("\\n").length : 0;',
  "}",
];
export const GALLERY_HIGHLIGHTS: readonly Highlight[] = JSON.parse(
  '[[0,31,"comment"],[0,31,"spell"],[32,38,"keyword.import"],[39,47,"keyword.function"],[48,53,"variable"],[48,53,"function"],[53,54,"punctuation.bracket"],[54,58,"variable"],[54,58,"variable.parameter"],[58,59,"punctuation.delimiter"],[58,59,"punctuation.delimiter"],[60,66,"type.builtin"],[66,67,"punctuation.bracket"],[67,68,"punctuation.delimiter"],[67,68,"punctuation.delimiter"],[69,75,"type.builtin"],[76,77,"punctuation.bracket"],[80,86,"keyword.return"],[87,91,"variable"],[91,92,"punctuation.delimiter"],[92,98,"variable.member"],[99,100,"operator"],[101,102,"number"],[103,104,"keyword.conditional.ternary"],[105,109,"variable"],[109,110,"punctuation.delimiter"],[110,115,"variable.member"],[110,115,"function.method.call"],[115,116,"punctuation.bracket"],[116,120,"string"],[117,119,"string.escape"],[120,121,"punctuation.bracket"],[121,122,"punctuation.delimiter"],[122,128,"variable.member"],[129,130,"punctuation.delimiter"],[129,130,"keyword.conditional.ternary"],[131,132,"number"],[132,133,"punctuation.delimiter"],[134,135,"punctuation.bracket"]]',
);

/**
 * The recorded highlights in place of the client, so the gallery draws its block coloured from the
 * first frame, in a test as by hand, and writes no file.
 */
const GALLERY_HIGHLIGHTER: CodeHighlighter = {
  colours(filetype, text) {
    if (filetype !== "typescript" || text !== GALLERY_CODE.join("\n")) return undefined;
    return syntaxSpans(GALLERY_HIGHLIGHTS);
  },
  request: async (blocks) => blocks.map(() => undefined),
  dispose: async () => {},
};

/** Every block the reader draws, stored content with escape sequences among them. */
export const MARKDOWN_SAMPLE = [
  "# The reader: every block it draws",
  "",
  "A paragraph with **bold**, *italic*, ~~struck~~ and `code` text, a [link](https://example.com)",
  "and a wiki link to [[Another page]]. 日本語のテキストも幅で折り返します 👩‍💻 and café.",
  "A \x1b]52;c;aGFja2Vk\x07hostile \x1b[31mred\x1b[0m stretch draws plain.",
  "",
  "## Lists",
  "",
  "- A bullet",
  "  - nested once",
  "    - nested twice",
  "1. First",
  "2. Second",
  "- [x] A ticked task",
  "- [ ] An open task",
  "",
  "> A quote behind a bar,",
  "> with a second line.",
  "",
  "```ts",
  ...GALLERY_CODE,
  "```",
  "",
  "| Left | Centre | Right |",
  "|:-----|:------:|------:|",
  "| a | 日本語 | 1 |",
  "| a cell long enough to be cut at the end | 👩‍💻 | 22 |",
  "",
  "---",
  "",
  '<div class="raw">Raw HTML stays text</div>',
  "",
  "![An image draws its alt text](picture.png)",
  "",
  "::progress status=Done",
  "",
  ":::",
].join("\n");

/** Every layout block, each callout tone among them. */
export const BLOCKS_SAMPLE = [
  "::: tabs",
  "::: tab Summary",
  "The open tab's body, under the row of tabs.",
  ":::",
  "::: tab Checklist",
  "- [x] A ticked task",
  ":::",
  ":::",
  "",
  "::: details A closed expander",
  "Hidden until it opens.",
  ":::",
  "",
  "::: details An open expander open=yes",
  "Its body, under its title.",
  ":::",
  "",
  "::: callout A note",
  "The default tone.",
  ":::",
  "",
  "::: callout tone=tip",
  "A tip, titled by its tone.",
  ":::",
  "",
  "::: callout tone=warning A warning",
  ":::",
  "",
  "::: callout tone=danger A danger",
  ":::",
  "",
  "::: columns",
  "::: column",
  "Two columns side by side, as wide as each other.",
  ":::",
  "::: column",
  "- [x] A ticked task",
  "- [ ] An open task",
  ":::",
  ":::",
].join("\n");

export const TICKET_BLOCKS_SAMPLE = [
  "## Progress",
  "",
  "::progress",
  "",
  "## Ticket list",
  "",
  "::ticket-list limit=3",
  "",
  "## Ticket table",
  "",
  "::ticket-table columns=id,title,status,tags,assignee sort=status",
  "",
  "## Empty",
  "",
  "::ticket-list tag=none",
].join("\n");

const GALLERY_STATUSES: readonly StatusRecord[] = [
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
];

const GALLERY_TICKETS: readonly TicketRecord[] = [
  {
    id: 1,
    title: "Set up project store",
    description: null,
    status: "Done",
    category: "complete",
    tags: ["storage"],
    assignee: "ada",
    milestone: null,
    dependsOn: [],
    created: "2026-11-20T10:00:00.000Z",
    updated: "2026-11-21T12:00:00.000Z",
    etag: "AAAAAA",
  },
  {
    id: 2,
    title: "Draw ticket blocks in pages",
    description: null,
    status: "In progress",
    category: "started",
    tags: ["docs", "tui"],
    assignee: "grace",
    milestone: null,
    dependsOn: [1],
    created: "2026-11-21T10:00:00.000Z",
    updated: "2026-11-22T15:30:00.000Z",
    etag: "BBBBBB",
  },
  {
    id: 3,
    title: "Check page links",
    description: null,
    status: "To do",
    category: "unstarted",
    tags: ["docs"],
    assignee: null,
    milestone: null,
    dependsOn: [2],
    created: "2026-11-22T09:00:00.000Z",
    updated: "2026-11-22T09:00:00.000Z",
    etag: "CCCCCC",
  },
  {
    id: 4,
    title: "Ship compiled binaries",
    description: null,
    status: "Backlog",
    category: "backlog",
    tags: ["cli"],
    assignee: "linus",
    milestone: null,
    dependsOn: [],
    created: "2026-11-23T08:00:00.000Z",
    updated: "2026-11-23T08:00:00.000Z",
    etag: "DDDDDD",
  },
];

const GALLERY_TICKET_DATA: Partial<ReaderData> = {
  project: {
    handle: {
      id: "01900000-0000-7000-8000-000000000000" as never,
      name: "demo",
      close: async () => {},
    },
    name: "demo",
    settings: [],
    statuses: GALLERY_STATUSES,
    tickets: GALLERY_TICKETS,
    milestones: [],
    plans: [],
    folders: [],
    pages: [],
    bodies: new Map(),
    openThreadCounts: {},
    pageThreads: new Map(),
    inboxThreads: undefined,
    ticketComments: new Map(),
  },
};

export const GALLERY_PAGES = ["widgets", "markdown", "blocks", "ticket-blocks"] as const;
export type GalleryPage = (typeof GALLERY_PAGES)[number];

/** Which page of the gallery shows, outside React so a command can switch it. */
export interface GalleryPageStore {
  get(): GalleryPage;
  next(): void;
  subscribe(listener: () => void): () => void;
}

export function createGalleryPage(initial: GalleryPage = "widgets"): GalleryPageStore {
  let page = initial;
  const listeners = new Set<() => void>();
  return {
    get: () => page,
    next() {
      page = GALLERY_PAGES[(GALLERY_PAGES.indexOf(page) + 1) % GALLERY_PAGES.length] as GalleryPage;
      for (const listener of [...listeners]) listener();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export const WIDGETS = [
  "list",
  "tree",
  "table",
  "tabs",
  "checkbox",
  "button",
  "select",
  "form",
  "dialog",
] as const;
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

export function galleryCommands(focus: GalleryFocus, pages?: GalleryPageStore): CommandSpec[] {
  return [
    {
      id: "gallery.next-widget",
      title: "Next widget",
      layer: "page:gallery",
      keys: ["tab"],
      run: () => focus.next(),
    },
    {
      id: "gallery.next-page",
      title: "Next page",
      layer: "page:gallery",
      keys: ["p"],
      run: () => pages?.next(),
    },
  ];
}

const TABS = [
  { key: "about", label: "About" },
  { key: "keys", label: "Keys" },
  { key: "long", label: "A tab with a long label" },
];

const TAB_BODIES: Record<string, string> = {
  about: "Each switch mounts the body afresh.",
  keys: "Left and right switch tabs; so does a click.",
  long: "A label too long for the row gives up cells.",
};

/** Tabs, a checkbox, a button and a select; a form; a dialog drawn in place. */
function FormsRow({ focus, focused }: { focus: GalleryFocus; focused: GalleryWidget }) {
  const colours = useColours();
  const [tab, setTab] = useState("about");
  const [checked, setChecked] = useState(false);
  const [presses, setPresses] = useState(0);
  const [theme, setTheme] = useState(THEME_OPTIONS[0]?.value ?? "");
  const [values, setValues] = useState(FORM_OPENED);
  const [messages, setMessages] = useState<Record<string, string>>({});
  const [event, setEvent] = useState("Nothing yet");
  const focusOn = (widget: GalleryWidget) => () => focus.set(widget);
  return (
    // Raised over the rows below it, so the open select's list covers them.
    <box flexDirection="row" height={12} flexShrink={0} gap={2} zIndex={1}>
      <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
        <box height={3} flexShrink={0} flexDirection="column">
          <Tabs
            tabs={TABS}
            selected={tab}
            onSelect={setTab}
            focused={focused === "tabs"}
            onFocusRequest={focusOn("tabs")}
            body={(key) => <Text fg={colours.mutedText}>{TAB_BODIES[key] ?? ""}</Text>}
          />
        </box>
        <Checkbox
          label="A checkbox: space, enter or a click"
          checked={checked}
          onChange={setChecked}
          focused={focused === "checkbox"}
          onFocusRequest={focusOn("checkbox")}
        />
        <box flexDirection="row" height={1} flexShrink={0}>
          <Button
            label={`Pressed ${presses} times`}
            onPress={() => setPresses((count) => count + 1)}
            focused={focused === "button"}
            onFocusRequest={focusOn("button")}
          />
        </box>
        <Line fg={colours.mutedText}>Theme (a select):</Line>
        <Select
          options={THEME_OPTIONS}
          value={theme}
          onChange={setTheme}
          focused={focused === "select"}
          onFocusRequest={focusOn("select")}
        />
        <Line fg={colours.mutedText}>{`Last: ${event}`}</Line>
      </box>
      <box flexDirection="column" flexGrow={1} flexBasis={0} minWidth={0}>
        <Line fg={colours.accent}>Form: tab moves, ctrl+s saves, escape leaves</Line>
        <Form
          fields={FORM_FIELDS}
          values={values}
          onChange={(key, value) => setValues((was) => ({ ...was, [key]: value }))}
          messages={messages}
          onSubmit={(submitted, changed) => {
            const title = String(submitted.title).trim();
            setMessages(title === "" ? { title: "A title is needed" } : {});
            if (title !== "") setEvent(`saved, changed: ${changed}`);
          }}
          onCancel={(changed) => {
            setEvent(`form cancelled, changed: ${changed}`);
            focus.next();
          }}
          submitLabel="Save"
          cancelLabel="Cancel"
          focused={focused === "form"}
          onFocusRequest={focusOn("form")}
        />
      </box>
      <box flexDirection="column" width={46} flexShrink={0}>
        <Dialog
          title="The ticket changed"
          body="Someone saved it after you opened it. Tab and the arrows move, escape leaves."
          buttons={DIALOG_BUTTONS}
          initialButton="keep"
          onButton={(key) => setEvent(`dialog: ${key}`)}
          onCancel={() => {
            setEvent("dialog cancelled");
            focus.next();
          }}
          focused={focused === "dialog"}
          onFocusRequest={focusOn("dialog")}
        />
      </box>
    </box>
  );
}

/** The reader over a page of the blocks it draws. */
function ReaderPage(props: {
  readonly title: string;
  readonly body: string;
  readonly data?: Partial<ReaderData>;
}) {
  const colours = useColours();
  return (
    <box flexDirection="column" flexGrow={1} backgroundColor={colours.background}>
      <HighlighterProvider highlighter={GALLERY_HIGHLIGHTER}>
        <Reader
          title={props.title}
          body={props.body}
          {...(props.data === undefined ? {} : { data: props.data })}
          focused
        />
      </HighlighterProvider>
      <Footer />
    </box>
  );
}

export function Gallery(props: { focus: GalleryFocus; pages?: GalleryPageStore }) {
  useCommandLayer("page:gallery");
  const pages = useMemo(() => props.pages ?? createGalleryPage(), [props.pages]);
  const page = useSyncExternalStore(pages.subscribe, pages.get);
  if (page === "markdown") {
    return (
      <ReaderPage key={page} title="Markdown: p shows the layout blocks" body={MARKDOWN_SAMPLE} />
    );
  }
  if (page === "blocks") {
    return (
      <ReaderPage
        key={page}
        title="Layout blocks: p shows the ticket blocks"
        body={BLOCKS_SAMPLE}
      />
    );
  }
  if (page === "ticket-blocks") {
    return (
      <ReaderPage
        key={page}
        title="Ticket blocks: p shows the widgets"
        body={TICKET_BLOCKS_SAMPLE}
        data={GALLERY_TICKET_DATA}
      />
    );
  }
  return <WidgetsPage focus={props.focus} />;
}

function WidgetsPage({ focus }: { focus: GalleryFocus }) {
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
      <FormsRow focus={focus} focused={focused} />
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
  const pages = createGalleryPage();
  const keymap = createKeymap(renderer);
  const registry = createCommandRegistry({
    commands: [...APP_COMMANDS, ...galleryCommands(focus, pages)],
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
        <AppSlotProvider slot={createAppSlot()}>
          <CommandsProvider registry={registry} context={context}>
            <Gallery focus={focus} pages={pages} />
          </CommandsProvider>
        </AppSlotProvider>
      </LookProvider>
    </KeymapProvider>,
  );
}

if (import.meta.main) await main(process.argv.slice(2));
