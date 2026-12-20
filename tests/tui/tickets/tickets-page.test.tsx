import { afterEach, describe, expect, test } from "bun:test";
import type { TicketRecord } from "../../../src/core/entities/ticket.ts";
import type { RunContext } from "../../../src/tui/commands/registry.ts";
import { APP_SCREENS, type ScreenSet } from "../../../src/tui/shell/screens.tsx";
import { createAppStore } from "../../../src/tui/state/app-state.ts";
import {
  cursorTicket,
  rankPositions,
  type TicketView,
  viewTickets,
} from "../../../src/tui/state/tickets.ts";
import { useColours } from "../../../src/tui/theme.tsx";
import { TICKETS_COMMANDS } from "../../../src/tui/tickets/commands.ts";
import { useShownTicket } from "../../../src/tui/tickets/shown.ts";
import {
  TicketsPageOf,
  type TicketViewDefinitions,
} from "../../../src/tui/tickets/tickets-page.tsx";
import type { TicketViewProps } from "../../../src/tui/tickets/view.ts";
import { Button } from "../../../src/tui/widgets/button.tsx";
import { List } from "../../../src/tui/widgets/list.tsx";
import { Line } from "../../../src/tui/widgets/text.tsx";
import { mountApp } from "../commands/harness.tsx";
import { cursorLine, cursorRow } from "../frame.ts";
import { mountPerTest, step } from "../render.ts";
import { closeHandles } from "../state/helpers.ts";
import { lines, lineWith } from "../widgets/helpers.tsx";
import {
  BOARD_STATUSES,
  cliRankOrder,
  mountTickets as mountTicketsPage,
  rankOrder,
  runElsewhere,
  selectedId,
  spread,
  ticketsProject,
  viewOf,
} from "./helpers.tsx";

const mount = mountPerTest();
afterEach(closeHandles);

/** Six tickets: Backlog, To do, In progress, Done, Done, then Backlog again. */
const MIXED = spread(6, ["Backlog", ...BOARD_STATUSES, "Done"]);

/** The view's line: its name, its count and the selected ticket. */
function viewLine(frame: string): string {
  return lineWith(frame, " tickets; selected: ");
}

/** Runs `tickets.open` as a key would, with no key. */
function runOpen(app: ReturnType<typeof createAppStore>): unknown {
  const open = TICKETS_COMMANDS.find((spec) => spec.id === "tickets.open");
  return open?.run({ app: () => app } as unknown as RunContext);
}

/** A test-only stub view drawing its tickets as a plain list with name, count and selection. */
function StubView(
  props: TicketViewProps & { readonly name: string; readonly list: readonly TicketRecord[] },
) {
  const { name, list, tickets, selected, onSelect } = props;
  const colours = useColours();
  const cursor = cursorTicket(list, tickets, selected);
  useShownTicket(() => cursor ?? null);
  const at = selected === null ? undefined : rankPositions(tickets).get(selected);
  const chosen = at === undefined ? undefined : tickets[at];
  const summary = chosen === undefined ? "None" : `#${chosen.id} ${chosen.title}`;
  const count = list.length === 1 ? "1 ticket" : `${list.length} tickets`;
  return (
    <box flexDirection="column" flexGrow={1} flexBasis={0}>
      <Line fg={colours.mutedText}>{`${name}: ${count}; selected: ${summary}`}</Line>
      <List
        items={list}
        itemKey={(ticket) => ticket.id}
        label={(ticket) => `#${ticket.id} ${ticket.title} (${ticket.status})`}
        cursor={cursor}
        onCursorChange={(key) => onSelect(Number(key))}
        empty="No tickets"
        focused={props.focused}
        onFocusRequest={props.onFocusRequest}
        active={props.active}
      />
    </box>
  );
}

/** Every ticket, the last in rank order first: its cursor is not on the first of `viewTickets`. */
function ReversedView(props: TicketViewProps) {
  const list = [...viewTickets("table", props.tickets)].reverse();
  return <StubView {...props} name="Reversed" list={list} />;
}

/** A view with tickets but no cursor on any, as a board with an empty column focused. */
function NoCursorView(_: TicketViewProps) {
  useShownTicket(() => null);
  return <box />;
}

/** A view that opens the last ticket in rank order through a button of its own. */
function OpenLastView(props: TicketViewProps) {
  useShownTicket(() => null);
  const last = props.tickets.at(-1)?.id;
  return (
    <box flexDirection="row" height={1}>
      <Button
        label="Open last"
        onPress={() => {
          if (last !== undefined) props.onOpen(last);
        }}
      />
    </box>
  );
}

const TEST_VIEWS: TicketViewDefinitions = {
  board: { label: "Board", View: NoCursorView },
  table: { label: "Table", View: ReversedView },
  backlog: { label: "Backlog", View: OpenLastView },
};

/** The app's screens with the Tickets page over the test's views. */
const TEST_SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => <TicketsPageOf views={TEST_VIEWS} /> },
};

function placeholder(view: TicketView, name: string) {
  return (props: TicketViewProps) => (
    <StubView {...props} name={name} list={viewTickets(view, props.tickets)} />
  );
}

/** Every view a placeholder, whose line and rows the page's checks read. */
const PLACEHOLDER_VIEWS: TicketViewDefinitions = {
  board: { label: "Board", View: placeholder("board", "Board") },
  table: { label: "Table", View: placeholder("table", "Table") },
  backlog: { label: "Backlog", View: placeholder("backlog", "Backlog") },
};

const PLACEHOLDER_SCREENS: ScreenSet = {
  ...APP_SCREENS,
  tickets: { ...APP_SCREENS.tickets, Component: () => <TicketsPageOf views={PLACEHOLDER_VIEWS} /> },
};

/** The page over placeholder views, unless the test gives screens of its own. */
function mountTickets(...[mount, loaded, options = {}]: Parameters<typeof mountTicketsPage>) {
  return mountTicketsPage(mount, loaded, { screens: PLACEHOLDER_SCREENS, ...options });
}

describe("the Tickets page", () => {
  test("the startup page board opens it on the Board view, its views as tabs", async () => {
    const loaded = await ticketsProject(MIXED);
    const { fixture, log } = loaded;
    expect(
      await loaded.app.actions.setProjectSetting({ key: "startupPage", value: "board" }),
    ).toBeUndefined();
    const app = createAppStore({ log, env: fixture.env });
    try {
      expect(await app.actions.open({ id: fixture.id, name: fixture.name, folders: [] })).toBe(
        true,
      );
      const { setup } = await mountApp(mount, {
        app,
        followLook: true,
        screens: PLACEHOLDER_SCREENS,
        renderer: { width: 100, height: 30 },
      });
      const frame = setup.captureCharFrame();
      expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["tickets"]);
      expect(viewOf(app)).toBe("board");
      expect(lines(frame)[0]).toMatch(/ +Board +Table +Backlog$/);
      expect(viewLine(frame)).toContain("Board: 4 tickets; selected: None");
    } finally {
      await app.getState().project?.handle.close();
    }
  });

  test("the views switch by ] and [ in turn, wrapping; the number keys do nothing", async () => {
    const loaded = await ticketsProject(MIXED);
    const { press, setup } = await mountTickets(mount, loaded);
    const { app } = loaded;
    expect(viewLine(setup.captureCharFrame())).toContain("Board: 4 tickets");
    expect(viewLine(await press("]"))).toContain("Table: 6 tickets");
    expect(viewLine(await press("]"))).toContain("Backlog: 2 tickets");
    expect(viewLine(await press("]"))).toContain("Board: 4 tickets");
    for (const key of ["2", "3"]) await press(key);
    expect(viewOf(app)).toBe("board");
    await press("]");
    for (const key of ["1", "3"]) await press(key);
    expect(viewOf(app)).toBe("table");
    await press("[");

    const forward: string[] = [];
    for (let turn = 0; turn < 3; turn++) {
      await press("]");
      forward.push(viewOf(app));
    }
    expect(forward).toEqual(["table", "backlog", "board"]);
    const back: string[] = [];
    for (let turn = 0; turn < 3; turn++) {
      await press("[");
      back.push(viewOf(app));
    }
    expect(back).toEqual(["backlog", "table", "board"]);
  });

  test("a click on a view's tab shows it", async () => {
    const loaded = await ticketsProject(MIXED);
    const { click } = await mountTickets(mount, loaded);
    expect(viewLine(await click("Table"))).toContain("Table: 6 tickets");
    expect(viewOf(loaded.app)).toBe("table");
    expect(viewLine(await click("Backlog"))).toContain("Backlog: 2 tickets");
    expect(viewLine(await click("Board"))).toContain("Board: 4 tickets");
    expect(viewOf(loaded.app)).toBe("board");
  });

  test("after a click on a tab, down moves the view's cursor and right does not switch views", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { click, arrow } = await mountTickets(mount, loaded);
    await click("Table");
    const frame = await arrow("down");
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorLine(frame)).toContain(`#${ids[1]} Ticket 2`);
    await arrow("right");
    expect(viewOf(app)).toBe("table");
  });

  test("help and the palette list its commands", async () => {
    const loaded = await ticketsProject(MIXED);
    const { press, pressEscape, setup } = await mountTickets(mount, loaded, { height: 60 });
    const titles = ["Next view", "Previous view", "Open ticket"];
    const help = await press("?");
    for (const title of titles) expect(help).toContain(title);
    for (const gone of ["Board view", "Table view", "Backlog view"])
      expect(help).not.toContain(gone);
    await pressEscape();
    await step(setup, () => setup.mockInput.pressKey("k", { ctrl: true }));
    const palette = await step(setup, () => setup.mockInput.typeText("view"));
    for (const title of titles.slice(0, 2)) expect(palette).toContain(title);
  });
});

describe("the selection", () => {
  test("select a ticket, switch view and back: the same ticket is selected", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { press, arrow } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    const frame = await arrow("down");
    const chosen = ids[2];
    expect(selectedId(app)).toBe(chosen ?? -1);
    expect(cursorLine(frame)).toContain(`#${chosen} Ticket 3 (In progress)`);

    // The backlog does not hold it: its cursor is on the next backlog ticket, the selection stays.
    const backlog = await press("]");
    expect(cursorLine(backlog)).toContain(`#${ids[5]} Ticket 6 (Backlog)`);
    expect(viewLine(backlog)).toContain(`selected: #${chosen} Ticket 3`);
    expect(cursorLine(await press("]"))).toContain(`#${chosen} Ticket 3`);

    const back = await press("]");
    expect(selectedId(app)).toBe(chosen ?? -1);
    expect(cursorLine(back)).toContain(`#${chosen} Ticket 3 (In progress)`);
  });

  test("a view that does not hold the selection changes it only when the user moves", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { arrow, setup } = await mountTickets(mount, loaded, { view: "backlog" });
    const shown = await step(setup, () => app.actions.selectTicket(ids[4] ?? -1));
    expect(cursorLine(shown)).toContain(`#${ids[5]} Ticket 6 (Backlog)`);
    expect(selectedId(app)).toBe(ids[4] ?? -1);
    const frame = await arrow("up");
    expect(selectedId(app)).toBe(ids[0] ?? -1);
    expect(cursorLine(frame)).toContain(`#${ids[0]} Ticket 1 (Backlog)`);
  });

  test("survives another page: Docs and back keep the view and the selection", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { press, arrow, click } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    await click("Docs");
    expect(app.getState().screens.map((screen) => screen.kind)).toEqual(["docs"]);
    // The page's keys are off while Docs is on show.
    await press("]");
    expect(viewOf(app)).toBe("table");
    const frame = await click("Tickets");
    expect(viewOf(app)).toBe("table");
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorLine(frame)).toContain(`#${ids[1]} Ticket 2`);
  });

  test("another process deletes the selected ticket: after a refresh the next one in order is selected", async () => {
    const loaded = await ticketsProject(spread(5, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { arrow, refresh, setup } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    const [, second, third] = ids;
    expect(selectedId(app)).toBe(second ?? -1);

    await runElsewhere(loaded, ["ticket", "delete", String(second)]);
    await step(setup);
    expect(selectedId(app)).toBe(second ?? -1);

    const frame = await refresh();
    expect(selectedId(app)).toBe(third ?? -1);
    expect(cursorLine(frame)).toContain(`#${third} Ticket 3`);
    expect(frame).not.toContain(`#${second} Ticket 2`);
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
  });

  test("with the last ticket in order deleted elsewhere, a refresh selects the one before it", async () => {
    const loaded = await ticketsProject(spread(3, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { press, refresh } = await mountTickets(mount, loaded, { view: "table" });
    await press("END");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    await runElsewhere(loaded, ["ticket", "delete", String(ids[2])]);
    const frame = await refresh();
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorLine(frame)).toContain(`#${ids[1]} Ticket 2`);
  });

  test("a view whose list holds no ticket at or after the selection puts its cursor on its last", async () => {
    const loaded = await ticketsProject(spread(3, ["To do", "Done", "Backlog"]));
    const { app, ids } = loaded;
    const { press, setup } = await mountTickets(mount, loaded, { view: "backlog" });
    await step(setup, () => app.actions.selectTicket(ids[2] ?? -1));
    const frame = await press("]");
    expect(cursorLine(frame)).toContain(`#${ids[1]} Ticket 2 (Done)`);
    expect(selectedId(app)).toBe(ids[2] ?? -1);
  });

  test("another process deletes the only ticket: after a refresh nothing is selected or opens", async () => {
    const loaded = await ticketsProject(spread(1, ["To do"]));
    const { app, ids } = loaded;
    const { enter, refresh } = await mountTickets(mount, loaded, { view: "table" });
    await enter();
    expect(selectedId(app)).toBe(ids[0] ?? -1);
    await runElsewhere(loaded, ["ticket", "delete", String(ids[0])]);
    const frame = await refresh();
    expect(selectedId(app)).toBeNull();
    expect(viewLine(frame)).toContain("Table: 0 tickets; selected: None");
    expect(frame).toContain("No tickets");
    expect(runOpen(app)).toBe(false);
    await enter();
    expect(app.getState().notice).toBeNull();
  });

  test("a refresh after another process moves the selected ticket keeps it selected", async () => {
    const loaded = await ticketsProject(spread(4, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { arrow, refresh } = await mountTickets(mount, loaded, { view: "table" });
    await arrow("down");
    await runElsewhere(loaded, ["ticket", "move", String(ids[1]), "--top"]);
    const frame = await refresh();
    expect(rankOrder(app)).toEqual(await cliRankOrder(loaded));
    expect(rankOrder(app)[0]).toBe(ids[1] ?? -1);
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(cursorLine(frame)).toContain(`#${ids[1]} Ticket 2`);
    // The first row of the list, under the view's line.
    expect(lines(frame)[cursorRow(frame) - 1]).toBe(viewLine(frame));
  });
});

describe("open", () => {
  test("enter opens the ticket under the cursor: it becomes the selection and its detail is pushed", async () => {
    const loaded = await ticketsProject(MIXED);
    const { app, ids } = loaded;
    const { enter } = await mountTickets(mount, loaded);
    const frame = await enter();
    expect(selectedId(app)).toBe(ids[1] ?? -1);
    expect(frame).toContain(`#${ids[1]} Ticket 2`);
    expect(frame).toContain("Description");
    expect(app.getState().screens.map((screen) => [screen.kind, screen.ticketId])).toEqual([
      ["tickets", undefined],
      ["ticket", ids[1]],
    ]);
  });

  test("a view with no tickets has nothing to open: enter does nothing, and help and the palette leave it out", async () => {
    const loaded = await ticketsProject(spread(2, ["To do"]));
    const { app } = loaded;
    const { enter, press, pressEscape, setup } = await mountTickets(mount, loaded, {
      view: "backlog",
      height: 60,
    });
    const frame = await enter();
    expect(frame).toContain("No tickets");
    expect(app.getState().notice).toBeNull();
    expect(selectedId(app)).toBeNull();
    const help = await press("?");
    expect(help).toContain("Next view");
    expect(help).not.toContain("Open ticket");
    await pressEscape();
    await press("k", { ctrl: true });
    const palette = await step(setup, () => setup.mockInput.typeText("ticket"));
    expect(palette).toContain("Commands");
    expect(palette).not.toContain("Open ticket");
  });

  test("enter opens the ticket the view reports under its cursor, not the first of its list", async () => {
    const loaded = await ticketsProject(spread(3, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { enter } = await mountTickets(mount, loaded, { view: "table", screens: TEST_SCREENS });
    const frame = await enter();
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(frame).toContain(`#${ids[2]} Ticket 3`);
    expect(app.getState().screens.at(-1)?.ticketId).toBe(ids[2] ?? -1);
  });

  test("a view that reports no ticket under its cursor has nothing to open", async () => {
    const loaded = await ticketsProject(spread(3, BOARD_STATUSES));
    const { app } = loaded;
    const { enter, press } = await mountTickets(mount, loaded, {
      screens: TEST_SCREENS,
      height: 60,
    });
    await enter();
    expect(app.getState().notice).toBeNull();
    expect(runOpen(app)).toBe(false);
    expect(await press("?")).not.toContain("Open ticket");
  });

  test("a view opens a ticket of its own choice through onOpen", async () => {
    const loaded = await ticketsProject(spread(3, BOARD_STATUSES));
    const { app, ids } = loaded;
    const { click } = await mountTickets(mount, loaded, {
      view: "backlog",
      screens: TEST_SCREENS,
    });
    await click("Open last");
    expect(selectedId(app)).toBe(ids[2] ?? -1);
    expect(app.getState().screens.at(-1)?.ticketId).toBe(ids[2] ?? -1);
  });
});
