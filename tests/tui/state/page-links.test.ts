import { afterEach, describe, expect, test } from "bun:test";
import type { PageRecord } from "../../../src/core/page.ts";
import { createPage, renamePage } from "../../../src/service/pages.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { brokenLinks } from "../../../src/tui/state/page-links.ts";
import { closeHandles, loadedApp } from "./helpers.ts";

afterEach(closeHandles);

function page(name: string, body: string | null): PageRecord {
  return { id: 0, name, folder: null, body, created: "", updated: "", etag: "" };
}

describe("brokenLinks", () => {
  test("counts the links to the old name in every body, its own page's included, and no other", () => {
    const pages = [
      page("New", "Me: [[old]]. Another: [[Other]]."),
      page("A", "[[Old]] and [[OLD|text]], in a list:\n\n- [ ] [[Old]]"),
      page("B", "Code is no link: `[[Old]]`\n\n```\n[[Old]]\n```"),
      page("C", null),
      page("Other", "[[#12]] [[Older]]"),
    ];
    expect(brokenLinks(pages, "Old")).toBe(4);
  });

  test("links side by side count one each", () => {
    expect(brokenLinks([page("New", "[[Old]][[Old]]")], "Old")).toBe(2);
  });

  test("a rename that only changes case, or to a name another page takes back, breaks nothing", () => {
    expect(brokenLinks([page("OLD", "[[Old]]")], "Old")).toBe(0);
    expect(brokenLinks([page("Old", "[[Old]]"), page("New", "")], "old")).toBe(0);
  });
});

describe("a rename's notice", () => {
  /** A project holding the pages given, loaded. */
  async function withPages(pages: readonly { name: string; body: string }[]) {
    const loaded = await loadedApp(0, async (handle) => {
      for (const page of pages) await createPage(handle, page);
    });
    const idOf = (app: AppStore, name: string) =>
      app.getState().project?.pages.find((page) => page.name === name)?.id ?? -1;
    return { ...loaded, idOf };
  }

  test("counts the links to the name the store holds, after a rename elsewhere", async () => {
    const { app, handle, idOf } = await withPages([
      { name: "A one", body: "See [[Mid]]." },
      { name: "Target", body: "" },
    ]);
    const target = idOf(app, "Target");
    await renamePage(handle, target, "Mid");
    // No refresh: the state still holds the name Target.
    expect(await app.actions.renamePage(target, "Goal")).toBeUndefined();
    expect(app.getState().notice).toBe("page renamed; 1 link points nowhere");
  });

  test("is none for a rename that leaves every link working, or only changes case", async () => {
    const { app, idOf } = await withPages([
      { name: "A one", body: "See [[Target]]." },
      { name: "Target", body: "" },
      { name: "Other", body: "" },
    ]);
    expect(await app.actions.renamePage(idOf(app, "Target"), "TARGET")).toBeUndefined();
    expect(await app.actions.renamePage(idOf(app, "Other"), "Else")).toBeUndefined();
    expect(app.getState().notice).toBeNull();
  });
});
