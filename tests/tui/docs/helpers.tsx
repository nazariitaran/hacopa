import { ManualClock } from "@opentui/core/testing";
import { act } from "react";
import type { DocSelection } from "../../../src/core/doc-tree.ts";
import type { FolderRecord } from "../../../src/core/entities/folder.ts";
import type { PageSummary } from "../../../src/core/entities/page.ts";
import { createFolder } from "../../../src/service/folders.ts";
import { createPage } from "../../../src/service/pages.ts";
import { setProjectSetting } from "../../../src/service/project-settings.ts";
import type { ProjectHandle } from "../../../src/service/projects.ts";
import { APP_COMMANDS } from "../../../src/tui/commands/app-commands.ts";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { MARK_WIDTH } from "../../../src/tui/widgets/rows.tsx";
import { mountApp } from "../commands/harness.tsx";
import { until } from "../frame.ts";
import { step } from "../render.ts";
import { type LoadedApp, loadedApp } from "../state/helpers.ts";
import { cliJson } from "../tickets/helpers.tsx";
import { columnOf, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

type Mount = Parameters<typeof mountApp>[0];

/** The titles of the app-wide commands the footer shows after a screen's own. */
const GLOBAL_TITLES: ReadonlySet<string> = new Set(
  APP_COMMANDS.filter((spec) => spec.layer === "global" && typeof spec.footer === "object").map(
    (spec) => spec.title,
  ),
);

/** A footer's hints without the app-wide ones, which `tests/tui/commands/` pins. */
export function pageHints(footer: string): string {
  return footer
    .split("  ")
    .filter((hint) => !GLOBAL_TITLES.has(hint.slice(hint.indexOf(" ") + 1)))
    .join("  ");
}

export interface DocsSpec {
  /** Folder paths, each created with the folders above it. */
  readonly folders?: readonly string[];
  /** Pages, each in the folder of its path or at the top level. */
  readonly pages?: readonly { name: string; folder?: string; body?: string }[];
  /** Sets the project's startup page to `docs` before the app loads. */
  readonly startOnDocs?: boolean;
}

export async function createDocs(handle: ProjectHandle, spec: DocsSpec): Promise<void> {
  for (const path of spec.folders ?? []) await createFolder(handle, path);
  for (const page of spec.pages ?? []) {
    await createPage(handle, {
      name: page.name,
      folder: page.folder ?? "",
      ...(page.body === undefined ? {} : { body: page.body }),
    });
  }
}

/** A registered project `demo` with no tickets and the folders and pages given, loaded. */
export function docsProject(spec: DocsSpec = {}): Promise<LoadedApp> {
  return loadedApp(0, async (handle, env) => {
    await createDocs(handle, spec);
    if (spec.startOnDocs === true) {
      await setProjectSetting(handle, { key: "startupPage", value: "docs" }, env);
    }
  });
}

export function selectedDoc(app: AppStore): DocSelection | null {
  return app.getState().docsPage.selected;
}

export function folderNamed(app: AppStore, path: string): FolderRecord {
  const found = app.getState().project?.folders.find((folder) => folder.path === path);
  if (found === undefined) throw new Error(`no folder has the path ${path}`);
  return found;
}

export function pageNamed(app: AppStore, name: string): PageSummary {
  const found = app.getState().project?.pages.find((page) => page.name === name);
  if (found === undefined) throw new Error(`no page is named ${name}`);
  return found;
}

/**
 * What `hacopa page-folder list --json` and `hacopa page list --json` say, archived ones included, as the
 * state would hold it.
 */
export async function cliDocs(loaded: LoadedApp): Promise<{ folders: unknown; pages: unknown }> {
  const folders = await cliJson(loaded, ["page-folder", "list", "--include-archived"]);
  const pages = await cliJson(loaded, ["page", "list", "--include-archived"]);
  return { folders, pages };
}

/** The tree's rows, each its indent and its name, read from the tree's box after the cursor's mark. */
export function treeRows(frame: string): string[] {
  const all = lines(frame);
  const top = all.findIndex((line) => line.includes("┌─Pages"));
  const rows: string[] = [];
  for (const line of all.slice(top + 1)) {
    const inside = /^ │(.*?)│/.exec(line)?.[1];
    if (inside === undefined || line.includes("└")) break;
    const text = inside.slice(MARK_WIDTH).trimEnd();
    if (text !== "") rows.push(text);
  }
  return rows;
}

/** The folders and pages the app state holds. */
export function stateDocs(app: AppStore): { folders: unknown; pages: unknown } {
  const project = app.getState().project;
  return { folders: project?.folders, pages: project?.pages };
}

/**
 * The app over the Docs page of the loaded project, as `runTui()` draws it, with key, click and
 * refresh helpers.
 */
export async function mountDocs(
  mount: Mount,
  loaded: LoadedApp,
  options: {
    width?: number;
    height?: number;
    screens?: ScreenSet;
    page?: "docs" | "none";
  } = {},
) {
  const { app } = loaded;
  const clock = new ManualClock();
  // A frame mounted earlier in the test may still draw this app.
  if (options.page !== "none") act(() => app.actions.showPage("docs"));
  const harness = await mountApp(mount, {
    app,
    followLook: true,
    renderer: { clock, width: options.width ?? 100, height: options.height ?? 30 },
    ...(options.screens === undefined ? {} : { screens: options.screens }),
  });
  const { setup } = harness;
  // The command layers register in an effect; the next frame has them.
  await step(setup);
  type PressKey = typeof setup.mockInput.pressKey;
  const press = (key: Parameters<PressKey>[0], modifiers?: Parameters<PressKey>[1]) =>
    step(setup, () => setup.mockInput.pressKey(key, modifiers));
  const arrow = (direction: "up" | "down" | "left" | "right") =>
    step(setup, () => setup.mockInput.pressArrow(direction));
  const enter = () => step(setup, () => setup.mockInput.pressEnter());
  const tab = () => step(setup, () => setup.mockInput.pressTab());
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
  };
  /** Types the text into the focused field, a key at a time. */
  const type = async (text: string) => {
    for (const letter of text) await press(letter);
    return setup.captureCharFrame();
  };
  /** Clicks the first cell of `text` on the first line, from row `from`, that holds it. */
  const click = async (text: string, from = 0) => {
    const frame = setup.captureCharFrame();
    const below = frame.split("\n").slice(from).join("\n");
    const row = from + rowOf(below, text);
    await step(setup, () => setup.mockMouse.click(columnOf(lineWith(below, text), text), row));
    return step(setup);
  };
  /** `app.refresh()` through its key, then frames until it has run. */
  const refresh = async () => {
    const before = app.getState().project;
    await press("r", { ctrl: true });
    return until(setup, () => app.getState().project !== before);
  };
  return {
    ...harness,
    clock,
    press,
    arrow,
    enter,
    tab,
    pressEscape,
    type,
    click,
    refresh,
  };
}
