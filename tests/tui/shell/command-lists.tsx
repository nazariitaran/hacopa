import { ManualClock } from "@opentui/core/testing";
import { useState } from "react";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { CommandSpec } from "../../../src/tui/commands/registry.ts";
import { useScreen } from "../../../src/tui/shell/screen-place.tsx";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { useColours } from "../../../src/tui/theme.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import type { RowKey } from "../../../src/tui/widgets/rows.tsx";
import { mountApp } from "../commands/harness.tsx";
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

/**
 * The app over the pages with a project open, the list page on show, with a clock for `escape`.
 * The test file closes the project with `afterEach(closeHandles)`.
 */
export async function mountPages(
  mount: ReturnType<typeof mountPerTest>,
  settings?: Record<string, unknown>,
) {
  const clock = new ManualClock();
  const { app } = await loadedApp(1);
  const harness = await mountApp(mount, {
    app,
    commands: PAGE_COMMANDS,
    screens: PAGES,
    renderer: { width: 70, height: 30, clock },
    ...(settings === undefined ? {} : { settings }),
  });
  await step(harness.setup, () => harness.app.actions.showPage("tickets"));
  await step(harness.setup);
  return { ...harness, clock };
}

/** The kinds of the screens on the stack, the top last. */
export function kinds(harness: { app: AppStore }): string[] {
  return harness.app.getState().screens.map((screen) => screen.kind);
}

/** The rows of the box titled `title`, their runs of spaces squeezed to two, the cursor's marked `›`. */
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
    rows.push(
      inside
        .slice(1, -1)
        .trim()
        .replace(/\s{2,}/g, "  "),
    );
  }
  return rows.filter((row) => row !== "");
}

/** The app's own screens with the settings over the Tickets page, focus on the status list. */
export async function mountStatusList(mount: ReturnType<typeof mountPerTest>) {
  const clock = new ManualClock();
  const { app } = await loadedApp(0);
  app.actions.showPage("tickets");
  const harness = await mountApp(mount, { app, renderer: { width: 100, height: 50, clock } });
  const { setup } = harness;
  await step(setup, () => setup.mockInput.pressKey(","));
  await step(setup, () => setup.mockInput.pressArrow("right"));
  // From the tab row, `shift+tab` wraps to the last part: the status list.
  await step(setup, () => setup.mockInput.pressTab({ shift: true }));
  return { ...harness, clock };
}
