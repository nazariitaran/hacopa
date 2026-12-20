import { Database } from "bun:sqlite";
import { afterEach, describe, expect, setSystemTime, test } from "bun:test";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { join } from "node:path";
import { ICONS } from "../../../src/core/icons.ts";
import { USER_SETTING_DEFAULTS } from "../../../src/core/settings.ts";
import { HACOPA } from "../../../src/core/themes/hacopa.ts";
import { LIGHT } from "../../../src/core/themes/light.ts";
import { createLogger } from "../../../src/log/logger.ts";
import { listProjectSettings, setProjectSetting } from "../../../src/service/project-settings.ts";
import { listStatuses } from "../../../src/service/statuses.ts";
import { listTickets } from "../../../src/service/tickets.ts";
import { listUserSettings } from "../../../src/service/user-settings.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { BASELINE_VERSION } from "../../../src/store/sqlite/migrations.ts";
import {
  createAppStore,
  NO_PROJECT_NOTICE,
  RESTART_NOTICE,
} from "../../../src/tui/state/app-state.ts";
import { EMPTY_REFRESH_CHANGES } from "../../../src/tui/state/refresh-changes.ts";
import { freshHome } from "../../workspace.ts";
import {
  closeHandles,
  databaseHash,
  loadedApp,
  logLines,
  screenKinds,
  stampDatabase,
  ticketRows,
} from "./helpers.ts";

afterEach(closeHandles);

function emptyApp(home = freshHome()) {
  const log = createLogger({ folder: mkdtempSync(join(home, "log-")), front: "tui" });
  return createAppStore({ log, env: { HACOPA_HOME: home } });
}

describe("the app state", () => {
  test("starts with no project, no screen, no notice, writable, the hacopa theme and Nerd Font icons", () => {
    const home = freshHome();
    expect(emptyApp(home).getState()).toMatchObject({
      project: null,
      screens: [],
      notice: null,
      noticeKind: "info",
      readOnly: false,
      theme: HACOPA,
      icons: ICONS["nerd-font"],
      start: null,
      user: USER_SETTING_DEFAULTS,
      settingsFile: join(home, "settings.json"),
      ticketsPage: { view: "board", selected: null },
      ticketTable: { sort: null, filter: "" },
      docsPage: { query: "", selected: null, closed: new Set() },
      inboxPage: { filter: "unread", query: "", sort: null, selected: null, index: 0 },
      milestonesPage: { query: "", selected: null, index: 0, ticket: null, ticketIndex: 0 },
      plansPage: { query: "", selected: null, index: 0 },
      refreshChanges: EMPTY_REFRESH_CHANGES,
    });
  });

  test("a load holds the project's name, settings, statuses and tickets in rank order", async () => {
    const { app, handle, fixture } = await loadedApp(5);
    const project = app.getState().project;
    expect(project?.handle).toBe(handle);
    expect(project?.name).toBe("demo");
    expect(project?.settings.map((entry) => entry.key)).toEqual([
      "name",
      "startupPage",
      "theme",
      "hideDoneAfterDays",
    ]);
    expect(project?.hideDoneBefore).toBeNull();
    expect(project?.statuses.map((status) => status.name)).toContain("Backlog");
    expect(project?.tickets.map((ticket) => ticket.id)).toEqual([...fixture.rankOrder]);
  });

  test("a subscriber hears each change until it unsubscribes", () => {
    const app = emptyApp();
    let calls = 0;
    const unsubscribe = app.subscribe(() => calls++);
    app.actions.showNotice("one");
    unsubscribe();
    app.actions.showNotice("two");
    expect(calls).toBe(1);
    expect(app.getState().notice).toBe("two");
  });

  test("a change makes a new state object and leaves the old one as it was", () => {
    const app = emptyApp();
    const before = app.getState();
    app.actions.pushScreen("tickets");
    expect(app.getState()).not.toBe(before);
    expect(before.screens).toEqual([]);
  });
});

describe("the screen stack", () => {
  test("push, replace and pop work on the top, and each screen gets a new id", () => {
    const app = emptyApp();
    const tickets = app.actions.pushScreen("tickets");
    const docs = app.actions.pushScreen("docs");
    expect(app.getState().screens).toEqual([tickets, docs]);
    const replaced = app.actions.replaceScreen("tickets");
    expect(replaced.id).not.toBe(docs.id);
    expect(app.getState().screens).toEqual([tickets, replaced]);
    app.actions.popScreen();
    app.actions.popScreen();
    app.actions.popScreen();
    expect(app.getState().screens).toEqual([]);
  });

  test("replace on an empty stack pushes", () => {
    const app = emptyApp();
    const top = app.actions.replaceScreen("docs");
    expect(app.getState().screens).toEqual([top]);
  });

  test("showing a page keeps the page of that kind at the bottom and closes what is over it", () => {
    const app = emptyApp();
    const tickets = app.actions.pushScreen("tickets");
    app.actions.pushScreen("docs");
    app.actions.pushScreen("docs");
    app.actions.showPage("tickets");
    expect(app.getState().screens).toEqual([tickets]);
    const before = app.getState();
    app.actions.showPage("tickets");
    expect(app.getState()).toBe(before);
  });

  test("showing another page, or one on an empty stack, makes it the only screen", () => {
    const app = emptyApp();
    app.actions.showPage("docs");
    const [docs] = app.getState().screens;
    expect(app.getState().screens).toEqual([{ id: docs?.id ?? 0, kind: "docs" }]);
    app.actions.pushScreen("tickets");
    app.actions.showPage("tickets");
    expect(screenKinds({ app })).toEqual(["tickets"]);
    expect(app.getState().screens[0]?.id).not.toBe(docs?.id);
  });
});

describe("the notice line", () => {
  test("holds one notice, the next replaces it, and clear empties it", () => {
    const app = emptyApp();
    app.actions.showNotice("first");
    app.actions.showNotice("second");
    expect(app.getState().notice).toBe("second");
    app.actions.clearNotice();
    expect(app.getState().notice).toBeNull();
  });

  test("a notice is info unless it is shown as an error, and clearing makes it info again", () => {
    const app = emptyApp();
    app.actions.showNotice("saved");
    expect(app.getState().noticeKind).toBe("info");
    app.actions.showNotice("it failed", "error");
    expect(app.getState().noticeKind).toBe("error");
    app.actions.clearNotice();
    expect(app.getState()).toMatchObject({ notice: null, noticeKind: "info" });
  });

  test("a refused write is an error notice", async () => {
    const app = emptyApp();
    await app.actions.createTicket({ title: "x" });
    expect(app.getState()).toMatchObject({ notice: NO_PROJECT_NOTICE, noticeKind: "error" });
  });
});

describe("writes", () => {
  test("a created ticket is put at the end of the loaded list, as the database holds it", async () => {
    const { app, handle } = await loadedApp();
    const created = await app.actions.createTicket({ title: "New one" });
    expect(created?.title).toBe("New one");
    expect(app.getState().project?.tickets).toEqual(await listTickets(handle));
  });

  test("an updated ticket replaces its old record", async () => {
    const { app, handle } = await loadedApp();
    const [first] = app.getState().project?.tickets ?? [];
    if (first === undefined) throw new Error("the fixture has tickets");
    const updated = await app.actions.updateTicket(first.id, { title: "Renamed" }, first.etag);
    expect(updated?.etag).not.toBe(first.etag);
    expect(app.getState().project?.tickets).toEqual(await listTickets(handle));
  });

  test("with no project open a write is refused with a notice", async () => {
    const app = emptyApp();
    expect(await app.actions.createTicket({ title: "x" })).toBeUndefined();
    expect(app.getState().notice).toBe(NO_PROJECT_NOTICE);
  });
});

describe("a newer database", () => {
  test("the next refresh turns the state read-only with the restart notice, and a write leaves the file unchanged", async () => {
    const { app, fixture } = await loadedApp();
    const before = app.getState().project;
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);
    const hash = databaseHash(fixture.databasePath);

    expect(await app.actions.refresh()).toBe(false);
    expect(app.getState().readOnly).toBe(true);
    expect(app.getState().notice).toBe(RESTART_NOTICE);
    expect(app.getState().project).toBe(before);

    app.actions.clearNotice();
    expect(await app.actions.createTicket({ title: "Refused" })).toBeUndefined();
    expect(app.getState().notice).toBe(RESTART_NOTICE);
    expect(app.getState().project).toBe(before);
    expect(databaseHash(fixture.databasePath)).toBe(hash);
    expect(ticketRows(fixture.databasePath)).toBe(3);
  });

  test("a write checks the stamp first and refuses without a refresh", async () => {
    const { app, fixture } = await loadedApp();
    const [first] = app.getState().project?.tickets ?? [];
    if (first === undefined) throw new Error("the fixture has tickets");
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);
    const hash = databaseHash(fixture.databasePath);

    expect(await app.actions.updateTicket(first.id, { title: "Refused" })).toBeUndefined();
    expect(app.getState().readOnly).toBe(true);
    expect(app.getState().notice).toBe(RESTART_NOTICE);
    expect(databaseHash(fixture.databasePath)).toBe(hash);
  });

  test("the state stays read-only after the stamp comes back", async () => {
    const { app, fixture } = await loadedApp();
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);
    await app.actions.refresh();
    stampDatabase(fixture.databasePath, SCHEMA_VERSION);
    expect(await app.actions.refresh()).toBe(true);
    expect(await app.actions.createTicket({ title: "Refused" })).toBeUndefined();
    expect(app.getState().readOnly).toBe(true);
    expect(ticketRows(fixture.databasePath)).toBe(3);
  });

  test("a refresh after a newer hacopa changed a table ends read-only with the restart notice", async () => {
    const { app, fixture } = await loadedApp();
    const db = new Database(fixture.databasePath);
    db.run("ALTER TABLE page_thread RENAME COLUMN resolved TO is_resolved");
    db.run("ALTER TABLE ticket RENAME COLUMN assignee TO owner");
    db.run(`PRAGMA user_version = ${SCHEMA_VERSION + 1}`);
    db.close();

    expect(await app.actions.refresh()).toBe(false);
    expect(app.getState().readOnly).toBe(true);
    expect(app.getState().notice).toBe(RESTART_NOTICE);
  });

  test("the log line has the code schema-version", async () => {
    const { app, fixture, logText } = await loadedApp();
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);
    await app.actions.refresh();
    expect(logLines(logText())).toMatchObject([
      {
        level: "error",
        front: "tui",
        project: fixture.id,
        event: "tui.error",
        code: "schema-version",
      },
    ]);
  });
});

describe("loading another project", () => {
  test("after a read-only one, makes the state writable again", async () => {
    const { app, fixture } = await loadedApp();
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);
    await app.actions.refresh();
    const other = await loadedApp();
    expect(await app.actions.load(other.handle)).toBe(true);
    expect(app.getState().readOnly).toBe(false);
    expect(await app.actions.createTicket({ title: "Allowed" })).toBeDefined();
    expect(ticketRows(other.fixture.databasePath)).toBe(4);
  });

  test("starts the Inbox's filters, sort and selection afresh, and a refresh keeps them", async () => {
    const { app } = await loadedApp();
    app.actions.filterInbox("all");
    app.actions.queryInbox("ada");
    app.actions.sortInbox({ column: "from", direction: "ascending" });
    app.actions.selectInboxItem(7, 3);
    await app.actions.refresh();
    expect(app.getState().inboxPage).toEqual({
      filter: "all",
      query: "ada",
      sort: { column: "from", direction: "ascending" },
      selected: 7,
      index: 3,
    });
    const other = await loadedApp();
    expect(await app.actions.load(other.handle)).toBe(true);
    expect(app.getState().inboxPage).toEqual({
      filter: "unread",
      query: "",
      sort: null,
      selected: null,
      index: 0,
    });
  });

  test("whose database is newer shows its message and leaves the open project writable", async () => {
    const { app, handle } = await loadedApp();
    const other = await loadedApp();
    stampDatabase(other.fixture.databasePath, SCHEMA_VERSION + 1);
    expect(await app.actions.load(other.handle)).toBe(false);
    expect(app.getState().notice).toContain("upgrade hacopa");
    expect(app.getState().readOnly).toBe(false);
    expect(app.getState().project?.handle).toBe(handle);
  });

  test("that fails logs with its id, then gives the log back the open project's", async () => {
    const { app, handle, log, logText } = await loadedApp();
    const other = await loadedApp();
    stampDatabase(other.fixture.databasePath, SCHEMA_VERSION + 1);
    await app.actions.load(other.handle);
    log.info("test.after");
    expect(logLines(logText())).toMatchObject([
      { event: "tui.error", project: other.handle.id },
      { event: "test.after", project: handle.id },
    ]);
  });
});

describe("a database stamped below the baseline", () => {
  test("turns the state read-only with the error's own message", async () => {
    const { app, fixture } = await loadedApp();
    stampDatabase(fixture.databasePath, BASELINE_VERSION - 1);
    await app.actions.refresh();
    expect(app.getState().readOnly).toBe(true);
    expect(app.getState().notice).toContain("recreate the project");
    expect(await app.actions.createTicket({ title: "Refused" })).toBeUndefined();
    expect(ticketRows(fixture.databasePath)).toBe(3);
  });
});

describe("a failing service call", () => {
  test("shows the error's message as the notice and logs its code, with none of the ticket's text", async () => {
    const { app, logText } = await loadedApp();
    const result = await app.actions.createTicket({
      title: "ZZMARKER title\twith a tab",
      description: "ZZMARKER description",
      assignee: "ZZMARKER",
    });
    expect(result).toBeUndefined();
    expect(app.getState().notice).toBe("a ticket title cannot contain a control character");
    expect(app.getState().noticeKind).toBe("error");
    expect(app.getState().readOnly).toBe(false);
    expect(logLines(logText())).toMatchObject([
      { level: "error", event: "tui.error", code: "validation" },
    ]);
    expect(logText()).not.toContain("ZZMARKER");
  });

  test("a conflict leaves the loaded ticket as it was", async () => {
    const { app, logText } = await loadedApp();
    const [first] = app.getState().project?.tickets ?? [];
    if (first === undefined) throw new Error("the fixture has tickets");
    const stale = first.etag === "000000" ? "111111" : "000000";
    const result = await app.actions.updateTicket(first.id, { title: "ZZMARKER" }, stale);
    expect(result).toBeUndefined();
    expect(app.getState().project?.tickets[0]).toBe(first);
    expect(logLines(logText())).toMatchObject([{ event: "tui.error", code: "conflict" }]);
    expect(logText()).not.toContain("ZZMARKER");
  });

  test("an error that is not hacopa's shows a notice that points to the log, which has its frames only", async () => {
    const { app, handle, log, logText } = await loadedApp();
    await handle.close();
    expect(await app.actions.refresh()).toBe(false);
    expect(app.getState().notice).toBe(`an unexpected error stopped the action; see ${log.file()}`);
    const [line] = logLines(logText());
    expect(line).toMatchObject({ level: "error", event: "tui.error" });
    expect(line).not.toHaveProperty("code");
    expect(String(line?.stack)).toMatch(/^\w*Error\n {4}at /);
  });
});

describe("refresh", () => {
  test("with no project open reads only the user's theme and icons", async () => {
    const app = emptyApp();
    const before = app.getState();
    expect(await app.actions.refresh()).toBe(true);
    expect(app.getState()).toEqual(before);
  });

  test("a read started before a write cannot land after it", async () => {
    const { app, handle } = await loadedApp();
    const refreshed = app.actions.refresh();
    const created = app.actions.createTicket({ title: "During a refresh" });
    await Promise.all([refreshed, created]);
    expect(app.getState().project?.tickets).toEqual(await listTickets(handle));
  });
});

describe("settings writes", () => {
  test("a user setting is saved, and the user settings and the look follow it", async () => {
    const { app, fixture } = await loadedApp();
    expect(await app.actions.setUserSetting("theme", "light")).toBeUndefined();
    expect(await app.actions.setUserSetting("icons", "nerd-font")).toBeUndefined();
    expect(app.getState()).toMatchObject({
      theme: LIGHT,
      icons: ICONS["nerd-font"],
      user: { theme: "light", icons: "nerd-font" },
    });
    expect(listUserSettings(fixture.env).filter((entry) => !entry.isDefault)).toHaveLength(2);
  });

  test("a refused value gives back its message, logs its code, writes nothing and leaves the notice", async () => {
    const { app, fixture, logText } = await loadedApp();
    const file = join(fixture.env.HACOPA_HOME, "settings.json");
    rmSync(file);
    expect(await app.actions.setUserSetting("icons", "emoji")).toBe(
      "icons is one of unicode, nerd-font",
    );
    expect(app.getState().notice).toBeNull();
    expect(existsSync(file)).toBe(false);
    expect(logLines(logText())).toMatchObject([
      { level: "error", event: "tui.error", code: "validation" },
    ]);
  });

  test("a project setting is saved into the loaded settings; the project's theme applies at once", async () => {
    const { app, handle } = await loadedApp();
    expect(await app.actions.setProjectSetting({ key: "theme", value: "monokai" })).toBeUndefined();
    expect(await app.actions.setProjectSetting({ key: "name", value: "renamed" })).toBeUndefined();
    expect(app.getState().theme.name).toBe("monokai");
    expect(app.getState().project?.name).toBe("renamed");
    expect(app.getState().project?.settings).toEqual(await listProjectSettings(handle));
  });

  test("the starting status moves, in the database and in the loaded statuses", async () => {
    const { app, handle } = await loadedApp();
    expect(await app.actions.setStartingStatus("Done")).toBeUndefined();
    expect(app.getState().project?.statuses).toEqual(await listStatuses(handle));
    const starting = app.getState().project?.statuses.filter((status) => status.isStarting);
    expect(starting?.map((status) => status.name)).toEqual(["Done"]);
  });

  test("the Done cut-off is counted from the load, from a change of its setting and from a refresh", async () => {
    const day = 86_400_000;
    const at = (iso: string) => setSystemTime(new Date(iso));
    try {
      at("2026-12-01T00:00:00.000Z");
      const { app, handle } = await loadedApp(1, (handle, env) =>
        setProjectSetting(handle, { key: "hideDoneAfterDays", value: 3 }, env),
      );
      const cutOff = () => app.getState().project?.hideDoneBefore;
      expect(cutOff()).toBe(Date.parse("2026-12-01T00:00:00.000Z") - 3 * day);
      at("2026-12-02T00:00:00.000Z");
      app.actions.selectTicket(app.getState().project?.tickets[0]?.id ?? -1);
      expect(cutOff()).toBe(Date.parse("2026-12-01T00:00:00.000Z") - 3 * day);
      expect(await app.actions.setProjectSetting({ key: "hideDoneAfterDays", value: 1 })).toBe(
        undefined,
      );
      expect(cutOff()).toBe(Date.parse("2026-12-01T00:00:00.000Z"));
      at("2026-12-04T00:00:00.000Z");
      expect(await app.actions.refresh()).toBe(true);
      expect(cutOff()).toBe(Date.parse("2026-12-03T00:00:00.000Z"));
      await app.actions.setProjectSetting({ key: "hideDoneAfterDays", value: undefined });
      expect(cutOff()).toBeNull();
      expect(await app.actions.load(handle)).toBe(true);
      expect(cutOff()).toBeNull();
    } finally {
      setSystemTime();
    }
  });

  test("a newer database refuses a project setting with the restart notice and turns read-only", async () => {
    const { app, fixture } = await loadedApp();
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);
    const hash = databaseHash(fixture.databasePath);
    expect(await app.actions.setProjectSetting({ key: "startupPage", value: "docs" })).toBe(
      RESTART_NOTICE,
    );
    expect(app.getState().readOnly).toBe(true);
    expect(await app.actions.setStartingStatus("Done")).toBe(RESTART_NOTICE);
    expect(databaseHash(fixture.databasePath)).toBe(hash);
  });

  test("with no project open a project setting is refused", async () => {
    expect(await emptyApp().actions.setStartingStatus("Done")).toBe(NO_PROJECT_NOTICE);
  });
});
