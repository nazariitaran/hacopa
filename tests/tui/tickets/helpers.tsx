import { expect } from "bun:test";
import { join } from "node:path";
import { ManualClock } from "@opentui/core/testing";
import type { StatusCategory } from "../../../src/core/status.ts";
import type { NewTicket, TicketRecord } from "../../../src/core/ticket.ts";
import { addStatus } from "../../../src/service/statuses.ts";
import { createTicket } from "../../../src/service/tickets.ts";
import type { ScreenSet } from "../../../src/tui/shell/screens.tsx";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import type { TicketView } from "../../../src/tui/state/tickets.ts";
import { ALL_COMMANDS, run as runCli } from "../../cli/harness.ts";
import { mountApp } from "../commands/harness.tsx";
import { type Mounted, step } from "../render.ts";
import { type LoadedApp, loadedApp } from "../state/helpers.ts";
import { columnOf, lineWith, rowOf } from "../widgets/helpers.tsx";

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
 * default ones, before the tickets.
 */
export async function ticketsProject(
  tickets: readonly NewTicket[],
  statuses: readonly AddedStatus[] = [],
): Promise<TicketsProject> {
  const ids: number[] = [];
  const loaded = await loadedApp(0, async (handle) => {
    for (const status of statuses) await addStatus(handle, status.name, status.category);
    for (const ticket of tickets) ids.push((await createTicket(handle, ticket)).id);
  });
  return { ...loaded, ids };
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

/** Draws frames until the check holds: a service call ends after the key that starts it. */
export async function until(setup: Mounted, check: () => boolean): Promise<string> {
  for (let tries = 0; tries < 200; tries++) {
    const frame = await step(setup, () => Bun.sleep(2));
    if (check()) return frame;
  }
  throw new Error("the check never held");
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
  app.actions.showPage("tickets");
  if (options.view !== undefined) app.actions.showTicketsView(options.view);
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
