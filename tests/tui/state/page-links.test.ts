import { afterEach, describe, expect, test } from "bun:test";
import type { PageRecord } from "../../../src/core/entities/page.ts";
import { createFolder } from "../../../src/service/folders.ts";
import { createPage, renamePage } from "../../../src/service/pages.ts";
import type { AppStore } from "../../../src/tui/state/app-state.ts";
import { brokenLinks, lostPaths } from "../../../src/tui/state/page-links.ts";
import { closeHandles, loadedApp } from "./helpers.ts";

afterEach(closeHandles);

function page(name: string, body: string | null, folder: string | null = null): PageRecord {
  return { id: 0, name, folder, body, created: "", updated: "", etag: "", archived: false };
}

describe("lostPaths", () => {
  test("a page's rename or move, or its folder's, takes its old path away", () => {
    const before = [page("Install", null, "guides"), page("Intro", null), page("Other", null)];
    const rest = before.slice(1);
    const lost = new Set(["guides/install"]);
    expect(lostPaths(before, [page("Setup", null, "guides"), ...rest])).toEqual(lost);
    expect(lostPaths(before, [page("Install", null), ...rest])).toEqual(lost);
    expect(lostPaths(before, [page("Install", null, "docs/guides"), ...rest])).toEqual(lost);
  });

  test("a rename that only changes case takes nothing away", () => {
    const before = [page("Install", null, "guides")];
    expect(lostPaths(before, [page("INSTALL", null, "Guides")])).toEqual(new Set());
  });
});

describe("brokenLinks", () => {
  test("counts the links to a lost path in every body, its own page's included, and no other", () => {
    const pages = [
      page("New", "Me: [[guides/old]]. Another: [[Other]]."),
      page("A", "[[Guides/Old]] and [[GUIDES/OLD|text]], in a list:\n\n- [ ] [[guides/Old]]"),
      page("B", "Code is no link: `[[guides/Old]]`\n\n```\n[[guides/Old]]\n```"),
      page("C", null),
      page("Other", "[[#12]] [[guides/Older]] [[Old]]"),
    ];
    expect(brokenLinks(pages, new Set(["guides/old"]))).toBe(4);
  });

  test("links side by side count one each", () => {
    expect(brokenLinks([page("New", "[[Old]][[Old]]")], new Set(["old"]))).toBe(2);
  });

  test("with no path lost, nothing counts", () => {
    expect(brokenLinks([page("Old", "[[Old]]")], new Set())).toBe(0);
  });
});

describe("a rename's or a move's notice", () => {
  /** A project holding the folders and pages given, loaded. */
  async function withPages(
    pages: readonly { name: string; body: string; folder?: string }[],
    folders: readonly string[] = [],
  ) {
    const loaded = await loadedApp(0, async (handle) => {
      for (const folder of folders) await createFolder(handle, folder);
      for (const page of pages) await createPage(handle, page);
    });
    const idOf = (app: AppStore, name: string) =>
      app.getState().project?.pages.find((page) => page.name === name)?.id ?? -1;
    const folderAt = (app: AppStore, path: string) =>
      app.getState().project?.folders.find((folder) => folder.path === path)?.id ?? -1;
    return { ...loaded, idOf, folderAt };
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

  test("a page's move and a folder's move or rename count the links to the paths they took away", async () => {
    const { app, idOf, folderAt } = await withPages(
      [
        {
          name: "Index",
          body: "[[guides/deep/Tune]], [[guides/Install]], [[archive/install]], [[Install]].",
        },
        { name: "Install", body: "Up: [[Index]].", folder: "guides" },
        { name: "Tune", body: "", folder: "guides/deep" },
      ],
      ["guides", "guides/deep", "archive"],
    );
    expect(await app.actions.moveFolder(folderAt(app, "guides/deep"), null)).toBeDefined();
    expect(app.getState().notice).toBe("folder moved; 1 link points nowhere");
    // The link to guides/Install breaks, and the one to archive/install now works.
    expect(
      await app.actions.movePage(idOf(app, "Install"), folderAt(app, "archive")),
    ).toBeDefined();
    expect(app.getState().notice).toBe("page moved; 1 link points nowhere");
    expect(await app.actions.renameFolder(folderAt(app, "archive"), "Old")).toBeUndefined();
    expect(app.getState().notice).toBe("folder renamed; 1 link points nowhere");
  });
});
