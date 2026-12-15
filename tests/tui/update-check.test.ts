import { describe, expect, test } from "bun:test";
import { mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { UPDATE_SOURCES } from "../../src/core/update-check.ts";
import { createLogger } from "../../src/log/logger.ts";
import type { Fetcher } from "../../src/service/update-check.ts";
import { setUserSetting } from "../../src/service/user-settings.ts";
import { createAppStore } from "../../src/tui/state/app-state.ts";
import { checkForUpdateAtStart, type UpdateCheckDeps } from "../../src/tui/update-check.ts";
import { freshHome } from "../workspace.ts";

const BREW = "/opt/homebrew/Cellar/hacopa/1.0.0/bin/hacopa";

function setUp(env: Record<string, string> = {}) {
  const home = freshHome();
  const logs = mkdtempSync(join(home, "log-"));
  const log = createLogger({ folder: logs, front: "tui" });
  const fullEnv = { HACOPA_HOME: home, ...env };
  const app = createAppStore({ log, env: fullEnv });
  const calls: string[] = [];
  const fetcher: Fetcher = async (url) => {
    calls.push(url);
    return Response.json({ version: "2.0.0" });
  };
  const deps: UpdateCheckDeps = {
    compiled: true,
    current: "1.0.0",
    executable: BREW,
    now: 1_800_000_000_000,
    fetcher,
  };
  const lines = () =>
    readdirSync(logs).flatMap((file) =>
      readFileSync(join(logs, file), "utf8")
        .trim()
        .split("\n")
        .map((line) => JSON.parse(line) as Record<string, unknown>),
    );
  return { app, log, env: fullEnv, calls, deps, lines };
}

describe("the update check at start", () => {
  test("a newer release becomes the notice and stays in the state for the settings", async () => {
    const { app, log, env, deps, lines } = setUp();
    await checkForUpdateAtStart(app, env, log, deps);
    const state = app.getState();
    expect(state.update).toEqual({ latest: "2.0.0", command: "brew upgrade hacopa" });
    expect(state.notice).toBe("hacopa 2.0.0 is available: brew upgrade hacopa");
    expect(state.noticeKind).toBe("info");
    const logged = lines().find((line) => line.event === "update.check");
    expect(logged).toMatchObject({ requested: true, answered: true, newer: true });
  });

  test("a notice already on show stays; the news still reaches the state", async () => {
    const { app, log, env, deps } = setUp();
    app.actions.showNotice("the theme nope is unknown", "error");
    await checkForUpdateAtStart(app, env, log, deps);
    expect(app.getState().notice).toBe("the theme nope is unknown");
    expect(app.getState().update?.latest).toBe("2.0.0");
  });

  test("the setting, the environment and a run from the source each ask nothing", async () => {
    const off = setUp();
    setUserSetting(off.env, "updateCheck", false);
    const offApp = createAppStore({ log: off.log, env: off.env });
    await checkForUpdateAtStart(offApp, off.env, off.log, off.deps);

    const byEnv = setUp({ HACOPA_NO_UPDATE_CHECK: "1" });
    await checkForUpdateAtStart(byEnv.app, byEnv.env, byEnv.log, byEnv.deps);

    const source = setUp();
    await checkForUpdateAtStart(source.app, source.env, source.log, {
      ...source.deps,
      compiled: false,
    });

    for (const each of [off, byEnv, source]) expect(each.calls).toEqual([]);
    expect(offApp.getState().update).toBeNull();
    expect(byEnv.app.getState().update).toBeNull();
    expect(source.app.getState().update).toBeNull();
  });

  test("HACOPA_TEST_UPDATE_SOURCES points the check at this machine, and nowhere else", async () => {
    const local = "http://127.0.0.1:1/latest.json http://127.0.0.1:1/latest";
    const cases: [string, string][] = [
      [local, "http://127.0.0.1:1/latest.json"],
      ["https://evil.test/latest.json http://127.0.0.1:1/latest", UPDATE_SOURCES.latestJson],
      ["http://127.0.0.1:1/latest.json ", UPDATE_SOURCES.latestJson],
    ];
    for (const [sources, asked] of cases) {
      const { app, log, env, deps, calls } = setUp({ HACOPA_TEST_UPDATE_SOURCES: sources });
      await checkForUpdateAtStart(app, env, log, deps);
      expect(calls).toEqual([asked]);
    }
  });
});
