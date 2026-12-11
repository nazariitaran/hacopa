import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec, RunContext } from "../../../src/tui/commands/registry.ts";
import { commandListOf } from "../../../src/tui/shell/command-lists.ts";
import { useScreen } from "../../../src/tui/shell/screen-place.tsx";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { useColours } from "../../../src/tui/theme.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { Tree, type TreeNode } from "../../../src/tui/widgets/tree.tsx";
import { type Harness, mountApp } from "../commands/harness.tsx";
import { CURSOR } from "../frame.ts";
import { type mountPerTest, step } from "../render.ts";
import { loadedApp } from "../state/helpers.ts";
import { lines } from "../widgets/helpers.tsx";

/** What the pages' commands ran, in order. */
export const pageRan: string[] = [];

/** `m` on the list page, `g` on the other page, and a page command that has nothing to do. */
export const PAGE_COMMANDS: readonly CommandSpec[] = [
  ...APP_COMMANDS,
  {
    id: "test.mark",
    title: "Mark",
    layer: "page:list",
    keys: ["m"],
    run: () => pageRan.push("mark"),
  },
  {
    id: "test.go",
    title: "Go elsewhere",
    layer: "page:other",
    keys: ["g"],
    run: () => pageRan.push("go"),
  },
  { id: "test.idle", title: "Idle", layer: "page:other", keys: [], run: () => false },
];

const ITEMS = ["ticket 1", "ticket 2", "ticket 3"];

/** A page whose list has focus while the page is on top. */
function ListPage() {
  const { isTop, active } = useScreen();
  const [cursor, setCursor] = useState<RowKey | undefined>(undefined);
  return (
    <List
      items={ITEMS}
      itemKey={(item) => item}
      cursor={cursor}
      onCursorChange={setCursor}
      focused={isTop}
      active={active}
    />
  );
}

function OtherPage() {
  const colours = useColours();
  return <text fg={colours.text} content="other page" />;
}

/** `tickets` is the list page, `docs` the other page. */
export const PAGES: ScreenSet = {
  ...APP_SCREENS,
  tickets: { title: "List", layer: "page:list", tab: true, Component: ListPage },
  docs: { title: "Other", layer: "page:other", tab: true, Component: OtherPage },
};

const NODES: readonly TreeNode[] = [
  { key: "a", depth: 0, label: "node a" },
  { key: "a.1", depth: 1, label: "node a.1" },
];

/** A page whose tree has focus while the page is on top. */
function TreePage() {
  const { isTop, active } = useScreen();
  const [cursor, setCursor] = useState<RowKey | undefined>(undefined);
  const [open, setOpen] = useState<ReadonlySet<RowKey>>(new Set());
  return (
    <Tree
      nodes={NODES}
      open={open}
      onOpenChange={(key, isOpen) =>
        setOpen((was) => {
          const next = new Set(was);
          if (isOpen) next.add(key);
          else next.delete(key);
          return next;
        })
      }
      cursor={cursor}
      onCursorChange={setCursor}
      focused={isTop}
      active={active}
    />
  );
}

/** `PAGES` with a tree page as `tickets`. */
export const TREE_PAGES: ScreenSet = {
  ...PAGES,
  tickets: { title: "Tree", layer: "page:tree", tab: true, Component: TreePage },
};

/**
 * The app over the pages with a project open, the list page on show, with a clock for `escape`.
 * The test file closes the project with `afterEach(closeHandles)`.
 */
export async function mountPages(
  mount: ReturnType<typeof mountPerTest>,
  settings?: Record<string, unknown>,
  screens: ScreenSet = PAGES,
) {
  const clock = new ManualClock();
  const { app } = await loadedApp(1);
  const harness = await mountApp(mount, {
    app,
    commands: PAGE_COMMANDS,
    screens,
    renderer: { width: 70, height: 30, clock },
    ...(settings === undefined ? {} : { settings }),
  });
  await step(harness.setup, () => harness.app.actions.showPage("tickets"));
  await step(harness.setup);
  return { ...harness, clock };
}

/** What a command's handler is given, for a test that runs one or reads the lists directly. */
export function runContext(harness: Harness): RunContext {
  const { setup, app, clipboard, keymap, registry } = harness;
  return {
    renderer: setup.renderer,
    app: () => app,
    quit: () => {},
    clipboard: clipboard.appClipboard,
    keymap,
    registry,
  };
}

/** The keys of each command the palette or help on top lists, by command id. */
export function listedKeys(app: AppStore): Record<string, readonly string[]> {
  const top = app.getState().screens.at(-1)?.id ?? -1;
  return Object.fromEntries(
    (commandListOf(app, top) ?? []).map(({ spec, keys }) => [spec.id, keys]),
  );
}

/**
 * The rows of the box titled `title`, their runs of spaces squeezed to two. The cursor's row starts
 * `› `, whatever mark and width the app draws it with.
 */
export function boxRows(frame: string, title: string): string[] {
  const all = lines(frame);
  const top = all.findIndex((line) => line.includes(`┌─${title}`));
  if (top < 0) return [];
  const left = all[top]?.indexOf(`┌─${title}`) ?? 0;
  const right = all[top]?.indexOf("┐", left) ?? 0;
  const rows: string[] = [];
  for (const line of all.slice(top + 1)) {
    const inside = line.slice(left, right + 1);
    if (inside.startsWith("└")) break;
    const row = inside.slice(1, -1).trim();
    const text = row.startsWith(CURSOR) ? `› ${row.slice(CURSOR.length).trim()}` : row;
    rows.push(text.replace(/\s{2,}/g, "  "));
  }
  return rows.filter((row) => row !== "");
}

/**
 * The help box's rows as `boxRows` gives them, in reading order: a row of sections after another,
 * parted by a blank line, and in each one column after another. Columns are parted by three or more
 * cells that every line leaves blank; a key and its title are parted by two.
 */
export function helpBoxRows(frame: string): string[] {
  const all = lines(frame);
  const top = all.findIndex((line) => line.includes("┌─Help"));
  if (top < 0) return [];
  const left = all[top]?.indexOf("┌─Help") ?? 0;
  const right = all[top]?.indexOf("┐", left) ?? 0;
  const inside: string[] = [];
  for (const line of all.slice(top + 1)) {
    if (line[left] === "└") break;
    // The last cell before the border is the scrollbar's.
    inside.push(line.slice(left + 1, right - 1));
  }
  const columns: [number, number][] = [];
  for (let x = 0; x < right - left - 2; x++) {
    if (inside.every((line) => (line[x] ?? " ") === " ")) continue;
    const last = columns.at(-1);
    if (last !== undefined && x - last[1] <= 2) last[1] = x + 1;
    else columns.push([x, x + 1]);
  }
  const blocks: string[][] = [[]];
  for (const line of inside) {
    if (line.trim() === "") blocks.push([]);
    else blocks.at(-1)?.push(line);
  }
  return blocks.flatMap((block) =>
    columns.flatMap(([from, to]) =>
      block
        .map((line) =>
          line
            .slice(from, to)
            .trim()
            .replace(/\s{2,}/g, "  "),
        )
        .filter((row) => row !== ""),
    ),
  );
}

/** The app's own screens with the settings over the Tickets page, focus on its sidebar. */
async function mountSettings(mount: ReturnType<typeof mountPerTest>) {
  const clock = new ManualClock();
  const { app } = await loadedApp(0);
  app.actions.showPage("tickets");
  const harness = await mountApp(mount, { app, renderer: { width: 100, height: 50, clock } });
  await step(harness.setup, () => harness.setup.mockInput.pressKey(","));
  return { ...harness, clock };
}

/** The settings with focus on the status list of the Statuses section. */
export async function mountStatusList(mount: ReturnType<typeof mountPerTest>) {
  const harness = await mountSettings(mount);
  const { setup } = harness;
  // The sidebar opens on General; Statuses is under it.
  await step(setup, () => setup.mockInput.pressArrow("down"));
  await step(setup, () => setup.mockInput.pressArrow("right"));
  return harness;
}

/** The settings with focus on the Appearance section's first field, the Theme select, closed. */
export async function mountThemeSelect(mount: ReturnType<typeof mountPerTest>) {
  const harness = await mountSettings(mount);
  const { setup } = harness;
  await step(setup, () => setup.mockInput.pressArrow("down"));
  await step(setup, () => setup.mockInput.pressArrow("down"));
  await step(setup, () => setup.mockInput.pressArrow("right"));
  return harness;
}
