// Takes the docs site's screenshots of pages into assets/site/: a sample project made through the
// CLI in a temporary data folder, the app drawn on OpenTUI's test renderer in the hacopa theme, and
// each frame painted by headless Chrome in FiraCode Nerd Font Mono. macOS only.
// Usage: bun scripts/site-shots.tsx [shot...]
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import type { TestRendererSetup } from "@opentui/core/testing";
import { HACOPA } from "../src/core/themes/hacopa.ts";
import { openSession, type Session } from "./site-shots/capture.tsx";
import { ownHome } from "./site-shots/home.ts";
import { PAGES } from "./site-shots/pages.ts";
import { crop, type Grid, gridOf, paint, trimmed } from "./site-shots/paint.ts";
import { hacopa, makeSampleProject } from "./site-shots/project.ts";

type PageKey = keyof typeof PAGES;

interface Shot {
  readonly name: string;
  readonly page: PageKey;
  /** `reader`: the page alone, cut from its screen; `docs`: the Docs page; `diagram`: the page's first diagram's screen. */
  readonly view: "reader" | "docs" | "diagram";
  readonly cols?: number;
  readonly rows?: number;
  /** Keys pressed on the screen before the capture. */
  readonly keys?: (setup: TestRendererSetup) => Promise<void>;
}

const tab = (setup: TestRendererSetup) => setup.mockInput.pressTab();

const SHOTS: readonly Shot[] = [
  { name: "docs-page", page: "overview", view: "docs", cols: 112, rows: 36 },
  { name: "markdown", page: "markdown", view: "reader", cols: 84 },
  { name: "links", page: "links", view: "reader", cols: 90 },
  { name: "callouts", page: "callouts", view: "reader", cols: 84 },
  {
    name: "tabs",
    page: "tabs",
    view: "reader",
    cols: 84,
    keys: async (setup) => {
      await tab(setup);
      setup.mockInput.pressArrow("right");
    },
  },
  { name: "details", page: "details", view: "reader", cols: 84 },
  { name: "columns", page: "columns", view: "reader", cols: 84 },
  { name: "ticket-list", page: "ticketList", view: "reader", cols: 96 },
  { name: "ticket-table", page: "ticketTable", view: "reader", cols: 96 },
  { name: "progress", page: "progress", view: "reader", cols: 84 },
  { name: "plan", page: "plan", view: "reader", cols: 120 },
  { name: "code", page: "code", view: "reader", cols: 96 },
  { name: "flowchart", page: "flowchart", view: "reader", cols: 110 },
  { name: "sequence", page: "sequence", view: "reader", cols: 96 },
  { name: "state", page: "state", view: "reader", cols: 96 },
  { name: "er", page: "er", view: "reader", cols: 96 },
  { name: "c4", page: "c4", view: "reader", cols: 110 },
  {
    name: "diagram-view",
    page: "flowchart",
    view: "diagram",
    cols: 96,
    rows: 30,
    keys: async (setup) => {
      setup.mockInput.pressArrow("down");
    },
  },
  { name: "mindmap", page: "mindmap", view: "reader", cols: 100 },
  {
    name: "mindmap-view",
    page: "mindmap",
    view: "diagram",
    cols: 96,
    rows: 24,
    keys: async (setup) => {
      // Every branch collapsed, then the first one focused and opened again.
      setup.mockInput.pressKey("c");
      setup.mockInput.pressArrow("right");
      setup.mockInput.pressArrow("right");
      setup.mockInput.pressEnter();
    },
  },
  { name: "problems", page: "problems", view: "reader", cols: 84 },
  {
    name: "find",
    page: "markdown",
    view: "reader",
    cols: 92,
    rows: 30,
    keys: async (setup) => {
      setup.mockInput.pressKey("f", { ctrl: true });
      await new Promise((resolve) => setTimeout(resolve, 40));
      await setup.renderOnce();
      for (const ch of "check") {
        setup.mockInput.pressKey(ch);
        await new Promise((resolve) => setTimeout(resolve, 20));
        await setup.renderOnce();
      }
      // Step to match 3/5 so both the active (amber) and other (teal) highlights are clearly visible.
      setup.mockInput.pressEnter();
      await new Promise((resolve) => setTimeout(resolve, 20));
      await setup.renderOnce();
      setup.mockInput.pressEnter();
    },
  },
];

const OUT = join(import.meta.dir, "../assets/site");
const BACKGROUND = hexToInts(HACOPA.colours.background);

function hexToInts(hex: string): number[] {
  const value = Number.parseInt(hex.slice(1), 16);
  return [(value >> 16) & 255, (value >> 8) & 255, value & 255, 255];
}

function pageId(session: Session, key: PageKey): number {
  const page = session.app.getState().project?.pages.find((one) => one.name === PAGES[key].name);
  if (page === undefined) throw new Error(`no page ${PAGES[key].name}`);
  return page.id;
}

/** The inside of the first box under the header: the reader's page. */
function readerOf(grid: Grid): Grid {
  const corners = new Set(["┌", "╭"]);
  const top = grid.findIndex(
    (row, index) => index > 0 && corners.has(row.find((c) => c.text.trim() !== "")?.text ?? ""),
  );
  const row = grid[top];
  if (row === undefined) throw new Error("no reader box on the screen");
  const left = row.findIndex((cell) => corners.has(cell.text));
  const right = row.findIndex(
    (cell, index) => index > left && (cell.text === "┐" || cell.text === "╮"),
  );
  const bottom = grid.findIndex(
    (line, index) => index > top && ["└", "╰"].includes(line[left]?.text ?? ""),
  );
  if (right < 0 || bottom < 0) {
    throw new Error("the reader box does not fit the screen: give the shot more rows or columns");
  }
  return crop(grid, {
    top: top + 1,
    left: left + 2,
    rows: bottom - top - 1,
    cols: right - left - 3,
  });
}

async function take(
  shot: Shot,
  cwd: string,
  env: Record<string, string | undefined>,
): Promise<void> {
  const session = await openSession(cwd, env, { cols: shot.cols ?? 90, rows: shot.rows ?? 70 });
  try {
    const { app } = session;
    const id = pageId(session, shot.page);
    app.actions.showPage("docs");
    if (shot.view === "docs") {
      const examples = app.getState().project?.folders.find((folder) => folder.name === "examples");
      if (examples !== undefined) app.actions.setFolderOpen(examples.id, false);
      app.actions.selectDoc({ kind: "page", id });
    } else if (shot.view === "diagram") {
      app.actions.pushDoc(id);
      await session.settle();
      app.actions.pushDiagram(id, 0);
    } else {
      app.actions.pushDoc(id);
    }
    await session.settle();
    if (shot.keys !== undefined) {
      await shot.keys(session.setup);
      await session.settle();
    }
    const grid = gridOf(session.capture());
    const out = join(OUT, `${shot.name}.png`);
    if (shot.view === "reader") {
      await paint(trimmed(readerOf(grid), BACKGROUND), { background: BACKGROUND }, out);
    } else {
      await paint(grid, { title: "beacon — hacopa", background: BACKGROUND }, out);
    }
    console.log(out);
  } finally {
    await session.close();
  }
}

const wanted = process.argv.slice(2);
const unknown = wanted.filter((name) => !SHOTS.some((shot) => shot.name === name));
if (unknown.length > 0) {
  console.error(
    `unknown shot: ${unknown.join(", ")}; shots: ${SHOTS.map((s) => s.name).join(", ")}`,
  );
  process.exit(2);
}
// A home folder of its own keeps the real agents' skills folders out of the shots, and the data
// folder inside it shows as ~/.hacopa.
const userHome = await ownHome();
const home = join(userHome, ".hacopa");
const cwd = join(userHome, "beacon");
mkdirSync(cwd);
const env = { ...process.env, HACOPA_HOME: home };
mkdirSync(OUT, { recursive: true });
makeSampleProject(cwd, home, Object.values(PAGES));
hacopa(cwd, home, ["settings", "set", "theme", HACOPA.name, "--scope", "user"]);
for (const shot of SHOTS) {
  if (wanted.length === 0 || wanted.includes(shot.name)) await take(shot, cwd, env);
}
process.exit(0);
