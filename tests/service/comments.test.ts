import { describe, expect, test } from "bun:test";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { PageThreadReanchor } from "../../src/core/entities/comment.ts";
import { isProjectId } from "../../src/core/ids.ts";
import { createAnchor } from "../../src/core/markdown/anchors.ts";
import { parsePage, segmentsOf } from "../../src/core/markdown/segments.ts";
import {
  addTicketComment,
  countOpenPageThreads,
  countTicketComments,
  createPageThread,
  deletePageThread,
  deleteTicketComment,
  getPageThread,
  listPageThreads,
  listTicketComments,
  reopenPageThread,
  replyToPageThread,
  resolvePageThread,
} from "../../src/service/comments.ts";
import { handleFor, type ProjectHandle } from "../../src/service/handle.ts";
import { createPage, getPage, writePageBody } from "../../src/service/pages.ts";
import { createTicket } from "../../src/service/tickets.ts";
import { createProjectDatabase } from "../../src/store/sqlite/sqlite-store.ts";
import type { Store } from "../../src/store/store.ts";
import { newProject, rejectionOf } from "../store/contract/helpers.ts";
import { withProject } from "./project.ts";

const REPO = join(import.meta.dir, "../..");
const RECORDER = join(REPO, "tests/cli/module-recorder.ts");
const PARSER = join(REPO, "src/core/markdown/");

function anchorFor(body: string, segmentIndex: number, quote: string) {
  const segments = segmentsOf(parsePage(body));
  const seg = segments[segmentIndex];
  if (seg === undefined) throw new Error(`missing segment ${segmentIndex}`);
  const start = seg.text.indexOf(quote);
  if (start === -1) throw new Error(`quote "${quote}" not found in "${seg.text}"`);
  const anchor = createAnchor(segments, segmentIndex, start, start + quote.length);
  if (anchor === undefined) throw new Error("anchor creation failed");
  return anchor;
}

/**
 * Runs `use` on a new project whose store records, for each re-anchor it applies, the ids of the
 * threads handed back changed: only those get their anchor rows rewritten.
 */
async function withRewrittenThreads(
  use: (project: ProjectHandle, rewritten: number[]) => Promise<void>,
): Promise<void> {
  const record = newProject();
  if (!isProjectId(record.id)) throw new Error("a new project id is malformed");
  const store = await createProjectDatabase(record);
  const rewritten: number[] = [];
  const recording =
    (reanchor: PageThreadReanchor): PageThreadReanchor =>
    (threads) => {
      const result = reanchor(threads);
      if (result.changed) {
        result.threads.forEach((next, i) => {
          if (next !== threads[i]) rewritten.push(next.id);
        });
      }
      return result;
    };
  const wrapped = new Proxy(store, {
    get(target, prop) {
      const value = Reflect.get(target, prop);
      if (prop !== "writePageBody") {
        return typeof value === "function" ? value.bind(target) : value;
      }
      return (...[page, body, now, ifEtag, reanchor]: Parameters<Store["writePageBody"]>) =>
        target.writePageBody(page, body, now, ifEtag, reanchor && recording(reanchor));
    },
  });
  const project = handleFor(record.id, record.name, wrapped);
  try {
    await use(project, rewritten);
  } finally {
    await project.close();
  }
}

describe("the comment service", () => {
  test("page thread and ticket comment lifecycle", async () => {
    await withProject(async (project) => {
      const body = "Alpha paragraph.\n\nBeta paragraph.\n";
      const page = await createPage(project, { name: "Spec", body });
      const thread = await createPageThread(
        project,
        "spec",
        [anchorFor(body, 0, "Alpha")],
        "Clarify alpha",
        "Ada",
      );
      expect(thread.resolved).toBe(false);
      expect(await countOpenPageThreads(project)).toEqual({ [page.id]: 1 });

      const replied = await replyToPageThread(project, thread.id, "Looks good", "Bob");
      expect(replied.comments).toHaveLength(2);
      expect(Date.parse(replied.updated)).toBeGreaterThan(Date.parse(thread.updated));

      const resolved = await resolvePageThread(project, thread.id);
      expect(resolved.resolved).toBe(true);
      expect(await countOpenPageThreads(project)).toEqual({});

      const reopened = await reopenPageThread(project, thread.id);
      expect(reopened.resolved).toBe(false);
      expect(await getPageThread(project, thread.id)).toEqual(reopened);
      expect(await listPageThreads(project, { page: "Spec", status: "open" })).toEqual([reopened]);

      const deleted = await deletePageThread(project, thread.id);
      expect(deleted.deleted.id).toBe(thread.id);
      expect(await listPageThreads(project)).toEqual([]);

      const ticket = await createTicket(project, { title: "Track work" });
      const comment = await addTicketComment(project, ticket.id, "Started", "Ada");
      expect(await countTicketComments(project, ticket.id)).toBe(1);
      expect(await listTicketComments(project, ticket.id)).toEqual([comment]);
      expect((await deleteTicketComment(project, comment.id)).deleted).toEqual(comment);
      expect(await countTicketComments(project, ticket.id)).toBe(0);
    });
  });

  test("writePageBody re-anchors shifted anchors, detaches deleted text, re-attaches restored text, and skips unchanged threads", async () => {
    await withRewrittenThreads(async (project, rewritten) => {
      const initial = "First paragraph stays here.\n\nSecond paragraph has target word.\n";
      const page = await createPage(project, { name: "Guide", body: initial });

      const tStay = await createPageThread(
        project,
        page.id,
        [anchorFor(initial, 0, "First")],
        "Unchanged thread",
      );
      const tMove = await createPageThread(
        project,
        page.id,
        [anchorFor(initial, 1, "target")],
        "Moving thread",
      );

      // 1. Edit only the second paragraph so tMove shifts and tStay is unchanged.
      const shifted =
        "First paragraph stays here.\n\nInserted prefix before Second paragraph has target word.\n";
      const afterShift = await writePageBody(project, page.id, shifted, page.etag);
      const stayAfterShift = await getPageThread(project, tStay.id);
      const moveAfterShift = await getPageThread(project, tMove.id);

      expect(stayAfterShift).toEqual(tStay);
      expect(moveAfterShift.updated).toBe(tMove.updated);
      expect(moveAfterShift.anchors[0]).toMatchObject({
        quote: "target",
        detached: false,
        start: "Inserted prefix before Second paragraph has ".length,
        end: "Inserted prefix before Second paragraph has target".length,
      });
      // Only tMove's anchors are rewritten; tStay is untouched.
      expect(rewritten).toEqual([tMove.id]);

      // 2. Writing the exact same body rewrites nothing.
      rewritten.length = 0;
      const same = await writePageBody(project, page.id, shifted, afterShift.etag);
      expect(rewritten).toEqual([]);

      // 3. Stale ifEtag fails with conflict and leaves both body and anchors untouched.
      const conflict = await rejectionOf(
        writePageBody(project, page.id, "Completely replaced.", afterShift.etag),
      );
      expect(conflict.code).toBe("conflict");
      expect((await getPage(project, page.id)).body).toBe(shifted);
      expect(rewritten).toEqual([]);

      // 4. Deleting the quoted text marks the anchor detached; tStay remains untouched.
      const removed = "First paragraph stays here.\n\nSecond paragraph has no match.\n";
      const afterRemove = await writePageBody(project, page.id, removed, same.etag);
      const moveDetached = await getPageThread(project, tMove.id);
      expect(moveDetached.anchors[0]?.detached).toBe(true);
      expect(moveDetached.anchors[0]?.quote).toBe("target");
      expect(moveDetached.updated).toBe(tMove.updated);
      expect(rewritten).toEqual([tMove.id]);

      // 5. Restoring the text re-attaches the anchor.
      rewritten.length = 0;
      const restored = "First paragraph stays here.\n\nBack again with target word.\n";
      const afterRestore = await writePageBody(project, page.id, restored, afterRemove.etag);
      const moveReattached = await getPageThread(project, tMove.id);
      expect(moveReattached.anchors[0]).toMatchObject({
        quote: "target",
        detached: false,
        start: "Back again with ".length,
        end: "Back again with target".length,
      });
      expect(rewritten).toEqual([tMove.id]);

      // 6. Clearing the body (null or "") detaches all anchors.
      rewritten.length = 0;
      await writePageBody(project, page.id, null, afterRestore.etag);
      expect((await getPageThread(project, tStay.id)).anchors[0]?.detached).toBe(true);
      expect((await getPageThread(project, tMove.id)).anchors[0]?.detached).toBe(true);
      expect(rewritten).toEqual([tStay.id, tMove.id]);
    });
  });

  test("writePageBody re-anchors what it reads under the lock when threads changed since it re-anchored", async () => {
    const before = "Lead words.\n\nOne target here.\n\nTwo marker there.\n";
    const after = "New top.\n\nLead words.\n\nOne target here.\n\nTwo marker there.\n";
    const moved = (quote: string) => anchorFor(after, quote === "target" ? 2 : 3, quote);

    // Runs `between` on the real store just before the service's second write reaches it.
    async function interleaved(
      between: (store: Store, pageId: number) => Promise<unknown>,
      check: (project: ProjectHandle, pageId: number, etag: string) => Promise<void>,
    ) {
      const record = newProject();
      if (!isProjectId(record.id)) throw new Error("a new project id is malformed");
      const store = await createProjectDatabase(record);
      let writes = 0;
      let pageId = 0;
      const wrapped = new Proxy(store, {
        get(target, prop) {
          const value = Reflect.get(target, prop);
          if (prop !== "writePageBody") {
            return typeof value === "function" ? value.bind(target) : value;
          }
          return async (...args: Parameters<Store["writePageBody"]>) => {
            writes++;
            if (writes === 2) await between(target, pageId);
            return target.writePageBody(...args);
          };
        },
      });
      const project = handleFor(record.id, record.name, wrapped);
      try {
        const page = await createPage(project, { name: "Doc", body: before });
        pageId = page.id;
        await createPageThread(project, page.id, [anchorFor(before, 1, "target")], "First");
        await check(project, page.id, page.etag);
        expect(writes).toBe(2);
      } finally {
        await project.close();
      }
    }

    // A thread added in between is re-anchored too.
    await interleaved(
      (store, pageId) =>
        store.createPageThread(pageId, [anchorFor(before, 2, "marker")], "Late", null, Date.now()),
      async (project, pageId, etag) => {
        await writePageBody(project, pageId, after, etag);
        const threads = await listPageThreads(project, { page: pageId });
        expect(threads.map((t) => t.anchors)).toEqual([[moved("target")], [moved("marker")]]);
      },
    );

    // Without an etag, a write in between that moved an anchor: the move is what gets re-anchored.
    await interleaved(
      (store, pageId) =>
        store.writePageBody(pageId, before, 1, undefined, (threads) => ({
          threads: threads.map((t) => ({ ...t, anchors: [anchorFor(before, 2, "marker")] })),
          changed: true,
        })),
      async (project, pageId) => {
        await writePageBody(project, pageId, after);
        expect((await getPageThread(project, 1)).anchors).toEqual([moved("marker")]);
      },
    );

    // A thread deleted in between is not written back.
    await interleaved(
      (store) => store.deletePageThread(1),
      async (project, pageId, etag) => {
        await writePageBody(project, pageId, after, etag);
        expect(await listPageThreads(project, { page: pageId })).toEqual([]);
      },
    );

    // A body written in between moves the etag on: the write fails and changes nothing.
    await interleaved(
      (store, pageId) => store.writePageBody(pageId, `${before}More.\n`, 1),
      async (project, pageId, etag) => {
        const conflict = await rejectionOf(writePageBody(project, pageId, after, etag));
        expect(conflict.code).toBe("conflict");
        expect((await getPage(project, pageId)).body).toBe(`${before}More.\n`);
        expect((await getPageThread(project, 1)).anchors).toEqual([anchorFor(before, 1, "target")]);
      },
    );
  });

  test("writePageBody lazily loads src/core/markdown/ only when threads exist and etag matches", async () => {
    const dir = mkdtempSync(join(tmpdir(), "hacopa-lazy-md-"));
    try {
      const noThreadsList = join(dir, "no-threads.txt");
      const conflictList = join(dir, "conflict.txt");
      const withThreadsList = join(dir, "with-threads.txt");
      const script = join(dir, "run.ts");
      await Bun.write(
        script,
        `
import { HacopaError } from ${JSON.stringify(join(REPO, "src/core/errors.ts"))};
import { createPageThread, getPageThread } from ${JSON.stringify(join(REPO, "src/service/comments.ts"))};
import { handleFor } from ${JSON.stringify(join(REPO, "src/service/handle.ts"))};
import { createPage, writePageBody } from ${JSON.stringify(join(REPO, "src/service/pages.ts"))};
import { createProjectDatabase } from ${JSON.stringify(join(REPO, "src/store/sqlite/sqlite-store.ts"))};

const mode = process.argv[2];
const id = Bun.randomUUIDv7();
const project = handleFor(id, "lazy", await createProjectDatabase({ id, name: "lazy" }));
try {
  const created = await createPage(project, { name: "Doc", body: "Hello world" });
  if (mode === "with-threads" || mode === "conflict-with-threads") {
    await createPageThread(
      project,
      "Doc",
      [{ segmentKey: "p:0", start: 0, end: 5, quote: "Hello", prefix: "", suffix: " world", detached: false }],
      "Note",
    );
  }
  if (mode === "conflict-with-threads") {
    const wrongEtag = created.etag === "AAAAAA" ? "BBBBBB" : "AAAAAA";
    let failed = false;
    try {
      await writePageBody(project, "Doc", "Prefix Hello world", wrongEtag);
    } catch (error) {
      if (error instanceof HacopaError && error.code === "conflict") failed = true;
      else throw error;
    }
    if (!failed) throw new Error("expected conflict");
  } else {
    const written = await writePageBody(project, "Doc", "Prefix Hello world", created.etag);
    if (written.etag === created.etag) throw new Error("expected new etag");
    if (mode === "with-threads") {
      const thread = await getPageThread(project, 1);
      if (thread.anchors[0]?.start !== 7) throw new Error("expected shifted anchor");
    }
  }
} finally {
  await project.close();
}
`,
      );

      async function runMode(mode: string, outFile: string): Promise<string[]> {
        const child = Bun.spawn([process.execPath, "--preload", RECORDER, script, mode], {
          cwd: REPO,
          stdin: "ignore",
          stdout: "pipe",
          stderr: "pipe",
          env: { ...process.env, MODULE_LIST_FILE: outFile },
        });
        const [stderr, code] = await Promise.all([child.stderr.text(), child.exited]);
        expect(`${code} ${stderr}`).toBe("0 ");
        return readFileSync(outFile, "utf8").split("\n").filter(Boolean);
      }

      const withoutThreads = await runMode("no-threads", noThreadsList);
      expect(withoutThreads.filter((p) => p.startsWith(PARSER))).toEqual([]);

      const onConflict = await runMode("conflict-with-threads", conflictList);
      expect(onConflict.filter((p) => p.startsWith(PARSER))).toEqual([]);

      const withThreads = await runMode("with-threads", withThreadsList);
      expect(withThreads).toContain(join(PARSER, "anchors.ts"));
      expect(withThreads).toContain(join(PARSER, "segments.ts"));
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});
