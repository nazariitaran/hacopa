import { expect, setSystemTime } from "bun:test";
import { join } from "node:path";
import { rgbToHex } from "@opentui/core";
import { ManualClock } from "@opentui/core/testing";
import { act } from "react";
import type { StatusCategory } from "../../../src/core/status.ts";
import { DARK } from "../../../src/core/themes/dark.ts";
import type { Theme } from "../../../src/core/themes/tokens.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import type { ProjectHandle } from "../../../src/service/handle.ts";
import { createMilestone, listMilestones } from "../../../src/service/milestones.ts";
import { listPages } from "../../../src/service/pages.ts";
import { listPlans } from "../../../src/service/plans.ts";
import { setProjectSetting } from "../../../src/service/settings.ts";
import { addStatus } from "../../../src/service/statuses.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { mountApp } from "../commands/harness.tsx";
import { CURSOR, until } from "../frame.ts";
import { type Mounted, step } from "../render.ts";
import { type LoadedApp, loadedApp } from "../state/helpers.ts";
import { columnOf, focusedButton, lines, lineWith, rowOf } from "../widgets/helpers.tsx";

type Mount = Parameters<typeof mountApp>[0];

/** The default statuses but Backlog, in status order. */
export const BOARD_STATUSES = ["To do", "In progress", "Done"] as const;

export interface AddedStatus {
  readonly name: string;
  readonly category: StatusCategory;
}

/** A second complete status, for a test that needs one beside Done. */
export const WONT_DO: AddedStatus = { name: "Won't do", category: "complete" };

export interface TicketsProject extends LoadedApp {
  /** The ids of the tickets created, in the order given, which is rank order. */
  ids: number[];
}

/** `count` tickets named `Ticket 1` up, given the statuses in turn. */
export function spread(count: number, statuses: readonly string[]): NewTicket[] {
  return Array.from({ length: count }, (_, index) => ({
    title: `Ticket ${index + 1}`,
    status: statuses[index % statuses.length] ?? "To do",
  }));
}

/**
 * A registered project `demo` holding exactly these tickets, created through the service in turn, so
 * rank order is the order given, and loaded into a new app state. `statuses` are added after the
 * default ones, and `milestones` in order, before the tickets.
 */
export async function ticketsProject(
  tickets: readonly NewTicket[],
  statuses: readonly AddedStatus[] = [],
  milestones: readonly string[] = [],
): Promise<TicketsProject> {
  const ids: number[] = [];
  const loaded = await loadedApp(0, async (handle) => {
    for (const status of statuses) await addStatus(handle, status.name, status.category);
    for (const milestone of milestones) await createMilestone(handle, milestone);
    for (const ticket of tickets) ids.push((await createTicket(handle, ticket)).id);
  });
  return { ...loaded, ids };
}

/** A ticket last changed `daysAgo` days before now, or now. */
export type AgedTicket = NewTicket & { readonly daysAgo?: number };

/**
 * `ticketsProject` with each ticket created `daysAgo` days back, in a project that hides Done tickets
 * unchanged for `hideAfter` days.
 */
export async function agedTicketsProject(
  tickets: readonly AgedTicket[],
  hideAfter = 30,
  statuses: readonly AddedStatus[] = [],
): Promise<TicketsProject> {
  const ids: number[] = [];
  const now = Date.now();
  const loaded = await loadedApp(0, async (handle, env) => {
    for (const status of statuses) await addStatus(handle, status.name, status.category);
    try {
      for (const { daysAgo = 0, ...ticket } of tickets) {
        setSystemTime(new Date(now - daysAgo * 86_400_000));
        ids.push((await createTicket(handle, ticket)).id);
      }
    } finally {
      setSystemTime();
    }
    await setProjectSetting(handle, { key: "hideDoneAfterDays", value: hideAfter }, env);
  });
  return { ...loaded, ids };
}

/** The id of the milestone, plan or page named exactly `name`. */
export async function idOf(
  handle: ProjectHandle,
  kind: "milestone" | "plan" | "page",
  name: string,
): Promise<number> {
  const all =
    kind === "milestone"
      ? await listMilestones(handle)
      : kind === "plan"
        ? await listPlans(handle)
        : await listPages(handle);
  const found = all.find((each) => each.name === name);
  if (found === undefined) throw new Error(`no ${kind} is named ${name}`);
  return found.id;
}

/** `idOf` as a command-line argument. */
export async function idArg(
  loaded: LoadedApp,
  kind: "milestone" | "plan" | "page",
  name: string,
): Promise<string> {
  return String(await idOf(loaded.handle, kind, name));
}

export function selectedId(app: AppStore): number | null {
  return app.getState().ticketsPage.selected;
}

export function selectedTicket(app: AppStore): TicketRecord | undefined {
  const id = selectedId(app);
  return app.getState().project?.tickets.find((ticket) => ticket.id === id);
}

export function viewOf(app: AppStore): TicketView {
  return app.getState().ticketsPage.view;
}

/** The ids of the state's tickets, in rank order. */
export function rankOrder(app: AppStore): number[] {
  return app.getState().project?.tickets.map((ticket) => ticket.id) ?? [];
}

export { until } from "../frame.ts";

const MAIN = join(import.meta.dir, "../../../src/main.ts");

/** Runs hacopa with `args` in a process of its own, against the project's data folder. */
export async function runElsewhere(loaded: LoadedApp, args: readonly string[]): Promise<string> {
  const child = Bun.spawn([process.execPath, MAIN, ...args, "--project", loaded.fixture.name], {
    env: { ...process.env, ...loaded.fixture.env },
    stdout: "pipe",
    stderr: "pipe",
  });
  if ((await child.exited) !== 0) {
    throw new Error(`the other process failed: ${await new Response(child.stderr).text()}`);
  }
  return new Response(child.stdout).text();
}

/** `hacopa <args> --json` run in-process against the same data folder: what the CLI says. */
export async function cliJson(loaded: LoadedApp, args: readonly string[]): Promise<unknown> {
  const result = await runCli([...args, "--project", loaded.fixture.name, "--json"], {
    home: loaded.fixture.env.HACOPA_HOME,
    commands: ALL_COMMANDS,
  });
  expect(result.stderr).toBe("");
  expect(result.exitCode).toBe(0);
  return JSON.parse(result.stdout);
}

/** The project's ticket ids as `hacopa ticket list --json` prints them, in rank order. */
export async function cliRankOrder(loaded: LoadedApp): Promise<number[]> {
  const listed = (await cliJson(loaded, ["ticket", "list"])) as TicketRecord[];
  return listed.map((ticket) => ticket.id);
}

/** A status's name as a board column's header shows it. */
export function heading(name: string): string {
  return name;
}

/**
 * The ids on the board cards under each named column, top to bottom, as drawn: a column runs from
 * its panel's left border to the next one's, and an id is read only on a card's title row, the one
 * below its top border, so a tag that is a number is never taken for one.
 */
export function columnsOf(frame: string, names: readonly string[]): number[][] {
  const all = lines(frame);
  const titles = names.map((name) => ` ${heading(name)}`);
  const row = all.findIndex((line) => titles.every((title) => line.includes(title)));
  if (row < 0) throw new Error(`no header row holds ${titles.join(",")}:\n${frame}`);
  const header = all[row] ?? "";
  // The header is the panel's border, a space and the icon before the title's space.
  const starts = titles.map((title) => columnOf(header, title) - 3);
  return names.map((_, index) => {
    const cells = all
      .slice(row + 1)
      .map((line) => [...line].slice(starts[index], starts[index + 1]).join(""));
    return cells.flatMap((line, at) => {
      const id =
        at > 0 && cells[at - 1]?.startsWith("│┌") ? /^││[ •]#(\d+) /.exec(line)?.[1] : undefined;
      return id === undefined ? [] : [Number(id)];
    });
  });
}

/** The board's cursor tints its card or empty column: `selection` with focus, `surface` without. */
function onCursor(bg: string, theme: Theme): boolean {
  return bg === theme.colours.selection || bg === theme.colours.surface;
}

/**
 * The id on the board card under the cursor, read from its tint, or null when no card has it. An id
 * is in `mutedText`, which tells it from a tag that is a number.
 */
export function boardCursor(setup: Mounted, theme: Theme = DARK): number | null {
  for (const line of setup.captureSpans().lines) {
    for (const span of line.spans) {
      const id = /^#(\d+)$/.exec(span.text)?.[1];
      const muted = rgbToHex(span.fg) === theme.colours.mutedText;
      if (id !== undefined && muted && onCursor(rgbToHex(span.bg), theme)) return Number(id);
    }
  }
  return null;
}

/** Where the board's cursor rests on an empty column: its `No tickets` line's row and column. */
export function parkedCell(
  setup: Mounted,
  theme: Theme = DARK,
): { row: number; column: number } | null {
  for (const [row, line] of setup.captureSpans().lines.entries()) {
    let column = 0;
    for (const span of line.spans) {
      if (span.text.includes("No tickets") && onCursor(rgbToHex(span.bg), theme)) {
        return { row, column: column + Bun.stringWidth(span.text.split("No tickets")[0] ?? "") };
      }
      column += span.width;
    }
  }
  return null;
}

/**
 * The row whose cursor mark stands right before `text`, from 0, or -1: for a frame where more than
 * one list draws a cursor, as a help box over a screen does.
 */
export function markedRowOf(frame: string, text: string): number {
  return lines(frame).findIndex((line) => {
    const at = line.indexOf(CURSOR);
    return (
      at >= 0 &&
      line
        .slice(at + CURSOR.length)
        .trimStart()
        .startsWith(text)
    );
  });
}

/** Presses `tab` until the button labelled `label`, brackets included, has focus. */
export async function tabToButton(setup: Mounted, label: string): Promise<string> {
  for (let tries = 0; tries < 20; tries++) {
    if (focusedButton(setup) === label) return setup.captureCharFrame();
    await step(setup, () => setup.mockInput.pressTab());
  }
  throw new Error(`no button ${label} took focus:\n${setup.captureCharFrame()}`);
}

/**
 * The app over the Tickets page of the loaded project, as `runTui()` draws it, on `view` (Board
 * unless given), with key, click and refresh helpers. `screens` replaces the app's screen set, as
 * for a Tickets page over views of the test's own (`TicketsPageOf`).
 */
export async function mountTickets(
  mount: Mount,
  loaded: LoadedApp,
  options: { view?: TicketView; width?: number; height?: number; screens?: ScreenSet } = {},
) {
  const { app } = loaded;
  const clock = new ManualClock();
  // A frame mounted earlier in the test may still draw this app.
  act(() => {
    app.actions.showPage("tickets");
    if (options.view !== undefined) app.actions.showTicketsView(options.view);
  });
  const harness = await mountApp(mount, {
    app,
    followLook: true,
    renderer: { clock, width: options.width ?? 100, height: options.height ?? 30 },
    ...(options.screens === undefined ? {} : { screens: options.screens }),
  });
  const { setup } = harness;
  type PressKey = typeof setup.mockInput.pressKey;
  const press = (key: Parameters<PressKey>[0], modifiers?: Parameters<PressKey>[1]) =>
    step(setup, () => setup.mockInput.pressKey(key, modifiers));
  const arrow = (direction: "up" | "down" | "left" | "right") =>
    step(setup, () => setup.mockInput.pressArrow(direction));
  const enter = () => step(setup, () => setup.mockInput.pressEnter());
  const pressEscape = async () => {
    await step(setup, () => setup.mockInput.pressEscape());
    return step(setup, () => clock.advance(20));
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
  return { ...harness, clock, press, arrow, enter, pressEscape, click, refresh };
}
