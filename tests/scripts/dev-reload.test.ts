import { beforeAll, describe, expect, test } from "bun:test";
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
import { load, parseDump } from "../../scripts/dev-reload.ts";
import {
  addTicketComment,
  createPageThread,
  deletePageThread,
  deleteTicketComment,
  listPageThreads,
  listTicketComments,
  replyToPageThread,
  resolvePageThread,
} from "../../src/service/comments.ts";
import {
  createFolder,
  deleteFolder,
  listCollapsedFolders,
  listFolders,
  moveFolder,
  renameFolder,
  setFolderArchived,
  setFoldersCollapsed,
} from "../../src/service/folders.ts";
import type { ProjectHandle } from "../../src/service/handle.ts";
import { listInboxItems, markInboxItems } from "../../src/service/inbox.ts";
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
  moveMilestone,
  updateMilestone,
} from "../../src/service/milestones.ts";
import {
  createPage,
  deletePage,
  movePage,
  readAllPages,
  renamePage,
  setPageArchived,
  writePageBody,
} from "../../src/service/pages.ts";
import { createPlan, deletePlan, listPlans, updatePlan } from "../../src/service/plans.ts";
import { openProject, resolveProject } from "../../src/service/projects.ts";
import { listTickets, updateTicket } from "../../src/service/tickets.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { databaseOf, newProject, ok, type Place, run } from "../cli/project-calls.ts";
import { catchHacopaError } from "../hacopa-error.ts";
import { freshHome, listTree, projectFolders, registryOf, workFolder } from "../workspace.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/dev-reload.ts");

function reload(args: readonly string[], home: string, cwd: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT, ...args], {
    cwd,
    env: { ...process.env, HACOPA_HOME: home },
    stdout: "pipe",
    stderr: "pipe",
  });
  return {
    exitCode: result.exitCode,
    stdout: result.stdout.toString(),
    stderr: result.stderr.toString(),
  };
}

async function build(place: Place): Promise<void> {
  const calls: [string[], string?][] = [
    [["settings", "set", "startupPage", "docs"]],
    [["status", "rename", "To do", "Todo"]],
    [["status", "add", "Won't do", "--category", "complete"]],
    [["status", "add", "Review", "--category", "started"]],
    [["status", "move", "Review", "--before", "In progress"]],
    [["status", "add", "Blocked", "--category", "started"]],
    [["status", "remove", "Blocked"]],
    [["status", "default", "Review"]],
    [
      ["ticket", "create", "--title", "Parse flags", "--description", "-", "--tag", "cli"],
      "Two\nlines",
    ],
    [
      [
        "ticket",
        "create",
        "--title",
        "Write help",
        "--assignee",
        "ada",
        "--tag",
        "Docs",
        "--tag",
        "cli",
      ],
    ],
    [["ticket", "create", "--title", "Release", "--depends-on", "1,2"]],
    [["ticket", "create", "--title", "Dropped", "--tag", "gone"]],
    [["ticket", "delete", "4"]],
    [["ticket", "move", "3", "--top"]],
    [["ticket", "update", "1", "--status", "Done"]],
  ];
  for (const [argv, stdin] of calls) ok(await run([...argv, "--json"], place, stdin));
  await withHandle(place.home, async (project) => {
    await createFolder(project, "Guide/Setup/Linux");
    await createFolder(project, "Notes");
    await createFolder(project, "Gone/Below");
    await createPage(project, { name: "Install", folder: "Guide/Setup", body: "# Install\n" });
    await createPage(project, { name: "Ärger", folder: "Notes", body: "\u001b[31mred\u001b[0m" });
    await createPage(project, { name: "Empty", folder: "Guide" });
    await createPage(project, { name: "Dropped", body: "x" });
    await createPage(project, { name: "Lost", folder: "Gone/Below", body: "y" });
    await writePageBody(project, "Install", "# Install\n\nSteps.\n");
    await renamePage(project, "Empty", "Blank");
    await movePage(project, "Blank", "");
    await renameFolder(project, "Notes", "Journal");
    await moveFolder(project, "Guide/Setup/Linux", "Journal");
    await deletePage(project, "Dropped");
    await deleteFolder(project, "Gone");
    await setFoldersCollapsed(project, [1, 4], true);

    const anchor1 = {
      segmentKey: "h:0",
      start: 0,
      end: 7,
      quote: "Install",
      prefix: "",
      suffix: "",
      detached: false,
    };
    const anchor2 = {
      segmentKey: "p:1",
      start: 0,
      end: 6,
      quote: "Steps.",
      prefix: "",
      suffix: "",
      detached: true,
    };
    const t1 = await createPageThread(
      project,
      "Install",
      [anchor1, anchor2],
      "Check heading",
      "Ada",
    );
    await replyToPageThread(project, t1.id, "Looks right", null, true);
    const t2 = await createPageThread(project, "Install", [anchor1], "Old note", "Bob");
    await resolvePageThread(project, t2.id);
    const t3 = await createPageThread(project, "Install", [anchor1], "Removed", null);
    await deletePageThread(project, t3.id);

    await addTicketComment(project, 1, "First note", "Ada");
    const droppedComment = await addTicketComment(project, 2, "Temporary", null, true);
    await deleteTicketComment(project, droppedComment.id);
    await addTicketComment(project, 2, "Kept note", "Bob", true);
    await markInboxItems(project, { item: 1 }, true);

    await createMilestone(project, "Alpha", "2026-12-31", "The **first** cut.");
    const beta = await createMilestone(project, "Beta");
    const dropped = await createMilestone(project, "Dropped");
    const uber = await createMilestone(project, "Über");
    await updateTicket(project, 1, { milestone: "alpha" });
    await updateTicket(project, 2, { milestone: "beta" });
    await updateTicket(project, 3, { milestone: "dropped" });
    await deleteMilestone(project, dropped.id);
    await moveMilestone(project, uber.id, "before", "Alpha");
    await updateMilestone(project, beta.id, { name: "Beta 2" });

    await createPlan(project, {
      name: "Launch",
      description: "Ship it.\n\n- then rest",
      lanes: "assignee",
      filter: 'id != 2 and (id = 3 or milestone in ("Alpha", "Über"))',
    });
    const gone = await createPlan(project, { name: "Gone", filter: "id = 1" });
    const rest = await createPlan(project, { name: "Rest", filter: 'milestone != "Beta 2"' });
    await updatePlan(project, rest.id, { filter: "id = 1" });
    await updatePlan(project, rest.id, { name: "Ärger" });
    await deletePlan(project, gone.id);
  });
}

async function plansOf(home: string): Promise<unknown> {
  let found: unknown;
  await withHandle(home, async (project) => {
    found = await listPlans(project);
  });
  return found;
}

async function milestonesOf(home: string): Promise<unknown> {
  let found: unknown;
  await withHandle(home, async (project) => {
    found = [
      await listMilestones(project),
      (await listTickets(project)).map((t) => [t.id, t.milestone]),
    ];
  });
  return found;
}

async function withHandle(home: string, use: (project: ProjectHandle) => Promise<void>) {
  const env = { HACOPA_HOME: home };
  const project = await openProject(resolveProject({ cwd: "/", env, project: "demo" }), env);
  try {
    await use(project);
  } finally {
    await project.close();
  }
}

async function pagesOf(home: string): Promise<unknown> {
  let found: unknown;
  await withHandle(home, async (project) => {
    found = [
      await listFolders(project, { includeArchived: true }),
      await readAllPages(project, { includeArchived: true }),
    ];
  });
  return found;
}

async function collapsedOf(home: string): Promise<number[]> {
  let found: number[] = [];
  await withHandle(home, async (project) => {
    found = await listCollapsedFolders(project);
  });
  return found;
}

async function commentsOf(home: string): Promise<unknown> {
  let found: unknown;
  await withHandle(home, async (project) => {
    found = [
      await listPageThreads(project),
      await listTicketComments(project, 1),
      await listTicketComments(project, 2),
      await listTicketComments(project, 3),
    ];
  });
  return found;
}

async function inboxOf(home: string): Promise<unknown> {
  let found: unknown;
  await withHandle(home, async (project) => {
    found = await listInboxItems(project);
  });
  return found;
}

async function listings(home: string, project = "demo"): Promise<string[]> {
  const place = { home, cwd: workFolder() };
  const out: string[] = [];
  for (const argv of [
    ["ticket", "list"],
    ["status", "list"],
    ["tag", "list"],
    ["settings", "list"],
  ]) {
    const result = await run([...argv, "--json", "--project", project], place);
    ok(result);
    out.push(result.stdout);
  }
  return out;
}

describe("dev-reload", () => {
  // A built project and its dump, which the tests below only read.
  let built: Place;
  let builtDump: string;
  beforeAll(async () => {
    built = await newProject();
    await build(built);
    builtDump = join(workFolder(), "built.json");
    expect(reload(["dump", builtDump], built.home, built.cwd).exitCode).toBe(0);
  });

  test("a dump loaded into another data folder lists the same tickets, statuses, folders and pages", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    const cwd = workFolder();

    const dumped = reload(["dump", file, "--project", "demo"], source.home, cwd);
    expect(dumped).toMatchObject({ exitCode: 0, stderr: "" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const data = await Bun.file(file).json();
    expect(data.version).toBe(11);
    expect(data.folders).toContainEqual({
      id: 4,
      parentId: null,
      name: "Journal",
      collapsed: true,
      archived: false,
    });
    expect(data.folders).toContainEqual({
      id: 2,
      parentId: 1,
      name: "Setup",
      collapsed: false,
      archived: false,
    });
    expect(data.sequences).toEqual({
      status: 7,
      ticket: 4,
      tag: 3,
      folder: 6,
      page: 5,
      page_thread: 3,
      page_comment: 4,
      ticket_comment: 3,
      milestone: 4,
      plan: 3,
      inbox_item: 3,
    });
    expect(data.inboxItems).toEqual([
      {
        id: 1,
        pageCommentId: 2,
        ticketCommentId: null,
        read: expect.any(Number),
        created: expect.any(Number),
      },
      { id: 3, pageCommentId: null, ticketCommentId: 3, read: null, created: expect.any(Number) },
    ]);
    for (const milestone of data.milestones) expect(milestone.etag).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(data.plans).toEqual([
      {
        id: 1,
        name: "Launch",
        description: "Ship it.\n\n- then rest",
        lanes: "assignee",
        filter: 'id != 2 and (id = 3 or milestone in ("Alpha", "Über"))',
        etag: expect.stringMatching(/^[A-Za-z0-9]{6}$/),
      },
      {
        id: 3,
        name: "Ärger",
        description: null,
        lanes: "none",
        filter: "id = 1",
        etag: expect.stringMatching(/^[A-Za-z0-9]{6}$/),
      },
    ]);

    const target = freshHome();
    const loaded = reload(["load", file], target, cwd);
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(listTree(cwd)).toEqual([]);

    const before = await listings(source.home);
    expect(await listings(target)).toEqual(before);
    expect(await inboxOf(target)).toEqual(await inboxOf(source.home));
    expect(before[0]).toContain('"Write help"');
    const pages = await pagesOf(source.home);
    expect(await pagesOf(target)).toEqual(pages);
    expect(JSON.stringify(pages)).toContain("Journal/Linux");
    expect(await collapsedOf(target)).toEqual([1, 4]);
    const comments = await commentsOf(source.home);
    expect(await commentsOf(target)).toEqual(comments);
    expect(JSON.stringify(comments)).toContain("Check heading");
    const milestones = await milestonesOf(source.home);
    expect(await milestonesOf(target)).toEqual(milestones);
    expect(milestones).toMatchObject([
      [
        { name: "Über", position: 0, date: null, tickets: 0 },
        { name: "Alpha", position: 1, date: "2026-12-31", tickets: 1, complete: 1 },
        { name: "Beta 2", position: 2, tickets: 1 },
      ],
      [
        [3, null],
        [1, "Alpha"],
        [2, "Beta 2"],
      ],
    ]);
    const plans = await plansOf(source.home);
    expect(await plansOf(target)).toEqual(plans);
    expect(plans).toMatchObject([
      {
        name: "Launch",
        filter: 'id != 2 and (id = 3 or milestone in ("Alpha", "Über"))',
        missing: [],
        tickets: 2,
        complete: 1,
      },
      { name: "Ärger", filter: "id = 1", tickets: 1 },
    ]);

    // The removed ids stay used: the next status, ticket, folder, page and comments get the same ids in both.
    for (const home of [source.home, target]) {
      const place = { home, cwd };
      ok(
        await run(
          ["status", "add", "Later", "--category", "unstarted", "--json", "--project", "demo"],
          place,
        ),
      );
      ok(await run(["ticket", "create", "--title", "New", "--json", "--project", "demo"], place));
      await withHandle(home, async (project) => {
        expect((await createFolder(project, "Later")).id).toBe(7);
        expect((await createPage(project, { name: "Later" })).id).toBe(6);
        const nextThread = await createPageThread(
          project,
          "Install",
          [
            {
              segmentKey: "h:0",
              start: 0,
              end: 7,
              quote: "Install",
              prefix: "",
              suffix: "",
              detached: false,
            },
          ],
          "After load",
        );
        expect(nextThread.id).toBe(4);
        expect(nextThread.comments[0]?.id).toBe(5);
        expect((await addTicketComment(project, 1, "After load")).id).toBe(4);
        expect((await createMilestone(project, "Later")).id).toBe(5);
        expect((await createPlan(project, { name: "Later" })).id).toBe(4);
      });
    }
    const statuses = (home: string) =>
      run(["status", "list", "--json", "--project", "demo"], { home, cwd });
    expect((await statuses(target)).stdout).toBe((await statuses(source.home)).stdout);
    const created = await run(["ticket", "show", "5", "--json", "--project", "demo"], {
      home: target,
      cwd,
    });
    expect(ok(created)).toMatchObject({ id: 5, title: "New", status: "Review" });
  });

  test("load refuses a project name the data folder has", async () => {
    const source = await newProject();
    const file = join(workFolder(), "demo.json");
    const cwd = workFolder();
    expect(reload(["dump", file], source.home, source.cwd).exitCode).toBe(0);
    const refused = reload(["load", file], source.home, cwd);
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain('a project named "demo" exists');
    const renamed = reload(["load", file, "--name", "copy"], source.home, cwd);
    expect(renamed.exitCode).toBe(1);
    expect(renamed.stderr).toContain("already holds project");
  });

  test("load refuses a dump of another format version", async () => {
    const file = join(workFolder(), "old.json");
    await Bun.write(file, JSON.stringify({ version: 0 }));
    const refused = reload(["load", file], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toStartWith("dev-reload: the dump file is not valid: its version is 0");
  });

  test.each([
    ["points at no comment", { pageCommentId: null, ticketCommentId: null }, "inbox item 1"],
    ["points at two comments", { pageCommentId: 2, ticketCommentId: 3 }, "inbox item 1"],
    ["points at a missing comment", { pageCommentId: 99 }, "page comment 99, which the dump lacks"],
  ])("load refuses an inbox item that %s", async (_, change, message) => {
    const dump = await Bun.file(builtDump).json();
    Object.assign(dump.inboxItems[0], change);
    const file = join(workFolder(), "inbox-bad.json");
    await Bun.write(file, JSON.stringify(dump));
    const refused = reload(["load", file], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain(message);
  });

  test("load refuses two inbox items on one comment", async () => {
    const dump = await Bun.file(builtDump).json();
    dump.inboxItems.push({ ...dump.inboxItems[0], id: 4 });
    const file = join(workFolder(), "inbox-twice.json");
    await Bun.write(file, JSON.stringify(dump));
    const refused = reload(["load", file], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("page comment 2 has two inbox items");
  });

  test("load refuses a dump whose page is archived other than true or false", async () => {
    const dump = await Bun.file(builtDump).json();
    dump.pages[0].archived = "false";
    const file = join(workFolder(), "archived-bad.json");
    await Bun.write(file, JSON.stringify(dump));
    const refused = reload(["load", file], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain("pages[0].archived");
  });

  test("a dump keeps the archived folders and pages", async () => {
    const source = await newProject();
    await withHandle(source.home, async (project) => {
      await createFolder(project, "Old/Inner");
      await createFolder(project, "Live");
      await createPage(project, { name: "Retired", folder: "Old/Inner", body: "x" });
      await createPage(project, { name: "Shelved", folder: "Live" });
      await createPage(project, { name: "Current", folder: "Live" });
      await setFolderArchived(project, "Old", true);
      await setPageArchived(project, "Shelved", true);
    });
    const file = join(workFolder(), "archived.json");
    expect(reload(["dump", file], source.home, source.cwd)).toMatchObject({ exitCode: 0 });
    const target = freshHome();
    expect(reload(["load", file], target, workFolder())).toMatchObject({
      exitCode: 0,
      stderr: "",
    });
    const pages = await pagesOf(source.home);
    expect(await pagesOf(target)).toEqual(pages);
    expect(pages).toMatchObject([
      [
        { path: "Live", archived: false },
        { path: "Old", archived: true },
        { path: "Old/Inner", archived: true },
      ],
      [
        { name: "Current", archived: false },
        { name: "Shelved", archived: true },
        { name: "Retired", archived: true },
      ],
    ]);
  });

  test("load --name gives the loaded project another name", async () => {
    const source = built;
    const file = builtDump;
    const target = freshHome();
    expect(reload(["load", file, "--name", "copy"], target, workFolder())).toMatchObject({
      exitCode: 0,
      stderr: "",
    });
    expect(registryOf(target).projects.map(({ name, folders }) => ({ name, folders }))).toEqual([
      { name: "copy", folders: [] },
    ]);
    const settings = ok(
      await run(["settings", "list", "--json", "--project", "copy"], { home: target, cwd: "/" }),
    );
    expect(settings).toContainEqual({
      scope: "project",
      key: "name",
      value: "copy",
      isDefault: false,
    });
    const [tickets, statuses, tags] = await listings(target, "copy");
    expect([tickets, statuses, tags]).toEqual((await listings(source.home)).slice(0, 3));
  });

  describe("load refuses a broken dump and leaves nothing behind", () => {
    type Dump = Awaited<ReturnType<ReturnType<typeof Bun.file>["json"]>>;
    let good: Dump;

    beforeAll(async () => {
      good = await Bun.file(builtDump).json();
    });

    type Change = (dump: Dump) => void;
    type ExpectedMessage = string | ((dump: Dump) => string);
    const cases: [string, Change, ExpectedMessage][] = [
      ["a second fixed status", (d) => (d.statuses[1].isFixed = true), "one fixed status"],
      [
        "no starting status",
        (d) => {
          for (const status of d.statuses) status.isStarting = false;
        },
        "one starting status",
      ],
      ["a ticket id of 0", (d) => (d.tickets[0].id = 0), "tickets[0].id"],
      ["a malformed rank", (d) => (d.tickets[0].rank = "!"), "ticket 1 has a rank"],
      ["a malformed etag", (d) => (d.tickets[0].etag = "x"), "ticket 1 has a malformed etag"],
      ["a cycle", (d) => (d.tickets[0].dependsOn = [3]), "the cycle 1 -> 3 -> 1"],
      [
        "a self-dependency",
        (d) => (d.tickets[1].dependsOn = [2]),
        "ticket 2 cannot depend on itself",
      ],
      [
        "a folder below itself",
        (d) => {
          d.folders[0].parentId = d.folders[1].id;
        },
        "folder 1 is below itself",
      ],
      [
        "a folder in a folder the dump lacks",
        (d) => (d.folders[1].parentId = 99),
        "folder 2 is in folder 99",
      ],
      [
        "two sibling folders named apart only by case",
        (d) => (d.folders[3].name = "guide"),
        "folders 1 and 4",
      ],
      ["a folder name with a slash", (d) => (d.folders[0].name = "a/b"), "folder 1:"],
      [
        "two pages named apart only by case outside ASCII",
        (d) => (d.pages[0].name = "ärger"),
        "pages 1 and 2",
      ],
      ["a page name starting with #", (d) => (d.pages[0].name = "#1"), "page 1:"],
      [
        "a live folder in an archived folder",
        (d) => (d.folders[0].archived = true),
        "folder 2 is live in the archived folder 1",
      ],
      [
        "a live page in an archived folder",
        (d) => {
          d.folders[0].archived = true;
          d.folders[1].archived = true;
        },
        "page 1 is live in the archived folder 2",
      ],
      [
        "a page in a folder the dump lacks",
        (d) => (d.pages[0].folderId = 99),
        "page 1 is in folder 99",
      ],
      ["an empty page body", (d) => (d.pages[0].body = ""), "page 1 has an empty body"],
      ["a malformed page etag", (d) => (d.pages[0].etag = "x"), "page 1 has a malformed etag"],
      [
        "an empty milestone description",
        (d) => (d.milestones[0].description = ""),
        (d) => `milestone ${d.milestones[0].id} has an empty description`,
      ],
      [
        "a plan description that is not text",
        (d) => (d.plans[0].description = 1),
        "plans[0].description",
      ],
      ["two tickets with one rank", (d) => (d.tickets[1].rank = d.tickets[0].rank), "ticket.rank"],
      [
        "a page thread on a page the dump lacks",
        (d) => (d.pageThreads[0].pageId = 99),
        "page thread 1 is on page 99",
      ],
      ["a page thread with no anchors", (d) => (d.pageThreads[0].anchors = []), "page thread 1:"],
      [
        "a page thread with no comments",
        (d) => (d.pageThreads[0].comments = []),
        "page thread 1 has no comments",
      ],
      [
        "a page comment with a blank body",
        (d) => (d.pageThreads[0].comments[0].body = "   "),
        "page comment 1:",
      ],
      [
        "a page comment with an empty author string",
        (d) => (d.pageThreads[0].comments[0].author = ""),
        "page comment 1 has an empty author",
      ],
      [
        "two page comments with the same id",
        (d) => (d.pageThreads[1].comments[0].id = d.pageThreads[0].comments[0].id),
        "two page comments have the id 1",
      ],
      [
        "a ticket comment on a ticket the dump lacks",
        (d) => (d.ticketComments[0].ticketId = 99),
        "ticket comment 1 is on ticket 99",
      ],
      [
        "a ticket comment with a blank body",
        (d) => (d.ticketComments[0].body = ""),
        "ticket comment 1:",
      ],
      [
        "two milestones named apart only by case outside ASCII",
        (d) => (d.milestones[0].name = "über"),
        "milestones 1 and 4",
      ],
      ["a blank milestone name", (d) => (d.milestones[0].name = " "), "milestone 1:"],
      [
        "a milestone date that is not a real day",
        (d) => (d.milestones[0].date = "2026-02-30"),
        "milestone 1 has a date",
      ],
      [
        "milestone positions that are not 0 to n - 1",
        (d) => (d.milestones[0].position = 5),
        "milestone positions",
      ],
      [
        "a malformed milestone etag",
        (d) => (d.milestones[0].etag = "abc"),
        "milestone 1 has a malformed etag",
      ],
      [
        "a ticket in a milestone the dump lacks",
        (d) => (d.tickets[0].milestoneId = 99),
        "ticket 1 is in milestone 99",
      ],
      [
        "two plans named apart only by case outside ASCII",
        (d) => (d.plans[0].name = "ärger"),
        "plans 1 and 3",
      ],
      ["a plan name holding a control character", (d) => (d.plans[0].name = "a\tb"), "plan 1:"],
      ["plan lanes of an unknown kind", (d) => (d.plans[0].lanes = "status"), "plan 1 has lanes"],
      ["a malformed plan etag", (d) => (d.plans[0].etag = ""), "plan 1 has a malformed etag"],
      [
        "a plan filter that does not parse",
        (d) => (d.plans[0].filter = "id = 1 or"),
        "plan 1: plan filter, line 1, column 10",
      ],
      [
        "a blank plan filter rather than null",
        (d) => (d.plans[0].filter = "  "),
        "plan 1 has a blank filter rather than null",
      ],
      ["a plan filter that is not text", (d) => (d.plans[0].filter = 1), "plans[0].filter"],
      [
        "a ticket comment with an empty author string",
        (d) => (d.ticketComments[0].author = ""),
        "ticket comment 1 has an empty author",
      ],
    ];
    for (const [name, change, message] of cases) {
      test(name, async () => {
        const broken = structuredClone(good);
        change(broken);
        const home = freshHome();
        const error = await catchHacopaError(() =>
          load(parseDump(broken), { env: { HACOPA_HOME: home } }),
        );
        expect([error.code, error.details]).toEqual(["validation", { rule: "dump-file" }]);
        expect(error.message).toContain(typeof message === "function" ? message(good) : message);
        expect(projectFolders(home)).toEqual([]);
        expect(registryOf(home).projects).toEqual([]);
      });
    }

    test("the script exits 1 on rows that do not fit the database, and leaves nothing behind", async () => {
      const broken = structuredClone(good);
      broken.tickets[1].rank = broken.tickets[0].rank;
      const path = join(workFolder(), "broken.json");
      await Bun.write(path, JSON.stringify(broken));
      const home = freshHome();
      const refused = reload(["load", path], home, workFolder());
      expect(refused.exitCode).toBe(1);
      expect(refused.stderr).toStartWith("dev-reload: the dump file is not valid: ");
      expect(projectFolders(home)).toEqual([]);
      expect(registryOf(home).projects).toEqual([]);
    });
  });

  test("load reports a file it cannot read", () => {
    const folder = workFolder();
    const refused = reload(["load", folder], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toContain(`${folder} could not be read: EISDIR`);
  });

  test("dump refuses a project with no database or no name row, and writes no file", async () => {
    const file = join(workFolder(), "demo.json");

    const unnamed = await newProject();
    const db = databaseOf(unnamed.home);
    db.run("DELETE FROM setting WHERE key = 'project-name'");
    db.close();
    const noName = reload(["dump", file], unnamed.home, unnamed.cwd);
    expect(noName.exitCode).toBe(1);
    expect(noName.stderr).toContain("the project database has no project-name setting");

    const missing = await newProject();
    const [project] = registryOf(missing.home).projects;
    rmSync(projectDatabasePath(project?.id ?? "", { HACOPA_HOME: missing.home }));
    const noDatabase = reload(["dump", file], missing.home, missing.cwd);
    expect(noDatabase.exitCode).toBe(1);
    expect(noDatabase.stderr).toContain('project "demo" has no database at');

    expect(await Bun.file(file).exists()).toBe(false);
  });
});
