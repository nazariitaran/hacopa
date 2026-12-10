import { describe, expect, test } from "bun:test";
import { bodyLines } from "../../src/core/body-lines.ts";
import { createAnchor } from "../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../src/core/markdown/segments.ts";
import {
  addTicketComment,
  createPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../src/service/comments.ts";
import { createFolder, setFolderArchived } from "../../src/service/folders.ts";
import type { ProjectHandle } from "../../src/service/handle.ts";
import { createPage, setPageArchived } from "../../src/service/pages.ts";
import {
  type ProjectSearchOptions,
  type ProjectSearchResult,
  searchProject,
} from "../../src/service/search.ts";
import { createTicket } from "../../src/service/tickets.ts";
import { rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

function anchorFor(body: string, quote: string) {
  const segments = segmentsOf(parsePage(body));
  const index = segments.findIndex((segment) => segment.text.includes(quote));
  const segment = segments[index];
  if (segment === undefined) throw new Error(`quote "${quote}" not found`);
  const start = segment.text.indexOf(quote);
  const anchor = createAnchor(segments, index, start, start + quote.length);
  if (anchor === undefined) throw new Error("anchor creation failed");
  return anchor;
}

const BODIES = {
  ticket: "Plan\n\n## Steps\nbuild for linux\n",
  install: "# Install\n\nSome text.\n\n## Linux\nrun the linux script\n",
  deep: "linux deep down",
  top: "nothing\nLinux at the top",
  gone: "linux in an archived folder",
  retired: "linux on an archived page",
};

interface Fixture {
  threadId: number;
  firstId: number;
  replyId: number;
  ticketCommentId: number;
  archivedId: number;
}

async function fixture(project: ProjectHandle): Promise<Fixture> {
  await createTicket(project, { title: "Linux support", description: BODIES.ticket });
  await createTicket(project, { title: "Windows", description: "no", status: "Done" });
  await createTicket(project, { title: "Other", status: "Done" });
  const comment = await addTicketComment(project, 2, "Linux later?\nmaybe windows too");

  await createFolder(project, "guides/os");
  await createPage(project, { name: "Install", folder: "guides", body: BODIES.install });
  await createPage(project, { name: "Deep", folder: "guides/os", body: BODIES.deep });
  const top = await createPage(project, { name: "Top", body: BODIES.top });
  const thread = await createPageThread(
    project,
    top.id,
    [anchorFor(BODIES.top, "nothing")],
    "a linux comment",
  );
  const replied = await replyToPageThread(project, thread.id, "first line\nreply about linux");
  await resolvePageThread(project, thread.id);

  await createFolder(project, "old");
  const gone = await createPage(project, { name: "Gone", folder: "old", body: BODIES.gone });
  const archived = await createPageThread(
    project,
    gone.id,
    [anchorFor(BODIES.gone, "archived")],
    "linux thread on an archived page",
  );
  await setFolderArchived(project, "old", true);
  const retired = await createPage(project, { name: "Retired", body: BODIES.retired });
  await setPageArchived(project, retired.id, true);

  return {
    threadId: thread.id,
    firstId: thread.comments[0]?.id ?? 0,
    replyId: replied.comments[1]?.id ?? 0,
    ticketCommentId: comment.id,
    archivedId: archived.comments[0]?.id ?? 0,
  };
}

const ALL = { perItem: 10, limit: 100 } as const;

function found(result: ProjectSearchResult): string[] {
  return result.matches.map((match) => `${match.kind} ${match.title ?? match.id}`).sort();
}

async function searchIn(
  options: ProjectSearchOptions,
  check: (result: ProjectSearchResult, fixture: Fixture) => void,
  query = "linux",
): Promise<void> {
  await withProject(async (project) => {
    const made = await fixture(project);
    check(await searchProject(project, query, { ...ALL, ...options }), made);
  });
}

describe("searchProject", () => {
  test("finds every kind, with what the output names beside each", async () => {
    await searchIn({}, (result, made) => {
      expect(found(result)).toEqual(
        [
          "page Top",
          "page guides/Install",
          "page guides/os/Deep",
          `page-comment ${made.firstId}`,
          `page-comment ${made.replyId}`,
          "ticket Linux support",
          `ticket-comment ${made.ticketCommentId}`,
        ].sort(),
      );
      const byKind = (kind: string) => result.matches.filter((match) => match.kind === kind);
      expect(byKind("ticket")[0]?.meta).toEqual({ kind: "ticket", status: "To do" });
      expect(byKind("ticket")[0]?.titleHit).toBe(true);
      expect(result.matches.find((match) => match.title === "guides/os/Deep")?.meta).toEqual({
        kind: "page",
        folder: "guides/os",
        archived: false,
      });
      expect(byKind("ticket-comment")[0]?.meta).toEqual({
        kind: "ticket-comment",
        ticketId: 2,
        ticketTitle: "Windows",
        status: "Done",
      });
      const reply = result.matches.find(
        (match) => match.kind === "page-comment" && match.id === made.replyId,
      );
      expect(reply?.meta).toEqual({
        kind: "page-comment",
        threadId: made.threadId,
        pageId: 3,
        pagePath: "Top",
        resolved: true,
        archived: false,
      });
      expect(reply?.hits.map((hit) => hit.line)).toEqual([2]);
    });
  });

  test("numbers body lines as bodyLines does, and a title hit has none", async () => {
    await searchIn({ scope: "tickets" }, (result) => {
      const ticket = result.matches[0];
      expect(ticket?.hits.map((hit) => hit.line)).toEqual([null, 4]);
      expect(bodyLines(BODIES.ticket)[3]).toBe(ticket?.hits[1]?.text);
      expect(ticket?.hits[1]?.headings).toEqual(["Steps"]);
    });
    await searchIn({ scope: "pages" }, (result) => {
      const install = result.matches.find((match) => match.title === "guides/Install");
      const lines = install?.hits.map((hit) => hit.line ?? 0) ?? [];
      expect(lines).toEqual([5, 6]);
      for (const [index, line] of lines.entries()) {
        expect(install?.hits[index]?.text).toBe(bodyLines(BODIES.install)[line - 1]);
      }
    });
  });

  test("--in narrows the kinds", async () => {
    const kinds = (result: ProjectSearchResult) => [
      ...new Set(result.matches.map((match) => match.kind)),
    ];
    await searchIn({ scope: "tickets" }, (result) => expect(kinds(result)).toEqual(["ticket"]));
    await searchIn({ scope: "pages" }, (result) => expect(kinds(result)).toEqual(["page"]));
    await searchIn({ scope: "comments" }, (result) =>
      expect(kinds(result).sort()).toEqual(["page-comment", "ticket-comment"]),
    );
  });

  test("a folder keeps its pages, the folders below it and their threads, and no tickets", async () => {
    await searchIn({ folder: "guides" }, (result) =>
      expect(found(result)).toEqual(["page guides/Install", "page guides/os/Deep"]),
    );
    await searchIn({ folder: "guides/os" }, (result) =>
      expect(found(result)).toEqual(["page guides/os/Deep"]),
    );
    await searchIn({ folder: "old", includeArchived: true }, (result, made) =>
      expect(found(result)).toEqual(["page old/Gone", `page-comment ${made.archivedId}`]),
    );
  });

  test("a status keeps its tickets and their comments, and no pages", async () => {
    await searchIn({ status: "done" }, (result, made) =>
      expect(found(result)).toEqual([`ticket-comment ${made.ticketCommentId}`]),
    );
    await searchIn({ status: "To do" }, (result) =>
      expect(found(result)).toEqual(["ticket Linux support"]),
    );
  });

  test("archived pages and folders and their threads only on request", async () => {
    await searchIn({ includeArchived: true }, (result) => {
      expect(found(result)).toContain("page old/Gone");
      expect(found(result)).toContain("page Retired");
      const archived = result.matches.filter(
        (match) =>
          (match.meta.kind === "page" || match.meta.kind === "page-comment") && match.meta.archived,
      );
      expect(archived.map((match) => match.kind).sort()).toEqual(["page", "page", "page-comment"]);
    });
    await searchIn({}, (result) => {
      expect(found(result)).not.toContain("page old/Gone");
      expect(found(result)).not.toContain("page Retired");
      expect(result.items).toBe(7);
    });
  });

  test("counts past the caps: items, hits, per kind, per word and the next offset", async () => {
    await searchIn(
      { perItem: 1, limit: 2 },
      (result) => {
        expect(result.terms).toEqual(["linux", "windows"]);
        expect(result.termItems).toEqual([7, 2]);
        expect(result.items).toBe(8);
        expect(result.hits).toBe(11);
        expect(result.shownHits).toBe(2);
        expect(result.next).toBe(2);
        expect(result.byKind.page).toMatchObject({ items: 3, hits: 4 });
        expect(result.byKind["page-comment"]).toMatchObject({ items: 2, hits: 2 });
        expect(result.byKind.ticket).toMatchObject({ items: 2, hits: 3 });
        expect(result.byKind["ticket-comment"]).toMatchObject({ items: 1, hits: 2 });
        // The ticket comment holds both words, so it comes first.
        expect(result.matches[0]?.kind).toBe("ticket-comment");
      },
      "linux windows",
    );
    await searchIn({ perItem: 1, limit: 2, offset: 6 }, (result) => {
      expect(result.shownHits).toBe(1);
      expect(result.next).toBeNull();
    });
  });

  test("a blank query is refused", async () => {
    await withProject(async (project) => {
      const error = await rejectionOf(searchProject(project, "  \t "));
      expect(error.code).toBe("validation");
      expect(error.details).toMatchObject({ rule: "search-query" });
    });
  });

  test("an unknown folder or status fails as the lists do", async () => {
    await withProject(async (project) => {
      expect((await rejectionOf(searchProject(project, "x", { folder: "nope" }))).details).toEqual(
        expect.objectContaining({ rule: "unknown-folder" }),
      );
      expect((await rejectionOf(searchProject(project, "x", { status: "nope" }))).details).toEqual(
        expect.objectContaining({ rule: "unknown-status" }),
      );
    });
  });
});
