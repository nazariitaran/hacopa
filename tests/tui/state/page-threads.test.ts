import { afterEach, describe, expect, test } from "bun:test";
import { createPage } from "../../../src/service/pages.ts";
import { SCHEMA_VERSION } from "../../../src/store/sqlite/database.ts";
import { RESTART_NOTICE } from "../../../src/tui/state/app-state.ts";
import { anchorFor, closeHandles, loadedApp, stampDatabase } from "./helpers.ts";

afterEach(closeHandles);

describe("page thread writes", () => {
  test("a database from a newer hacopa refuses them with the restart notice and turns read-only", async () => {
    const body = "Sync check sentence.";
    let pageId = -1;
    const { app, fixture } = await loadedApp(0, async (handle) => {
      pageId = (await createPage(handle, { name: "Sync", body })).id;
    });
    const made = await app.actions.createPageThread(pageId, [anchorFor(body, "Sync")], "Before");
    const threadId = made?.id ?? -1;
    expect(await app.actions.resolvePageThread(threadId)).toBeDefined();
    stampDatabase(fixture.databasePath, SCHEMA_VERSION + 1);

    expect(
      await app.actions.createPageThread(pageId, [anchorFor(body, "sentence")], "Blocked"),
    ).toBeUndefined();
    expect(app.getState().readOnly).toBe(true);
    expect(app.getState().notice).toBe(RESTART_NOTICE);
    expect(await app.actions.reopenPageThread(threadId)).toBeUndefined();
    expect(app.getState().notice).toBe(RESTART_NOTICE);
    const threads = app.getState().project?.pageThreads.get(pageId);
    expect(threads?.map((each) => each.resolved)).toEqual([true]);
  });
});
