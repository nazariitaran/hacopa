import { describe, expect, test } from "bun:test";
import { rmSync, statSync } from "node:fs";
import { join } from "node:path";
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
  listFolders,
  moveFolder,
  renameFolder,
} from "../../src/service/folders.ts";
import type { ProjectHandle } from "../../src/service/handle.ts";
import {
  createMilestone,
  deleteMilestone,
  listMilestones,
  moveMilestone,
  renameMilestone,
} from "../../src/service/milestones.ts";
import {
  createPage,
  deletePage,
  movePage,
  readAllPages,
  renamePage,
  writePageBody,
} from "../../src/service/pages.ts";
import {
  createPlan,
  deletePlan,
  listPlans,
  renamePlan,
  updatePlan,
} from "../../src/service/plans.ts";
import { openProject, resolveProject } from "../../src/service/projects.ts";
import { listTickets, updateTicket } from "../../src/service/tickets.ts";
import { projectDatabasePath } from "../../src/store/paths.ts";
import { databaseOf, newProject, ok, type Place, run } from "../cli/project-calls.ts";
import { freshHome, listTree, projectFolders, registryOf, workFolder } from "../workspace.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/dev-reload.ts");
// `v1-dump.json` is what `dev-reload.ts dump` wrote at format 1, before folders and pages, for the
// project `build` makes without them; `v1-listings.json` holds the ticket, status and tag lists it
// loads as.
const FIXTURES = join(import.meta.dir, "../fixtures/dev-reload");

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
    await replyToPageThread(project, t1.id, "Looks right", null);
    const t2 = await createPageThread(project, "Install", [anchor1], "Old note", "Bob");
    await resolvePageThread(project, t2.id);
    const t3 = await createPageThread(project, "Install", [anchor1], "Removed", null);
    await deletePageThread(project, t3.id);

    await addTicketComment(project, 1, "First note", "Ada");
    const droppedComment = await addTicketComment(project, 2, "Temporary", null);
    await deleteTicketComment(project, droppedComment.id);
    await addTicketComment(project, 2, "Kept note", "Bob");

    await createMilestone(project, "Alpha", "2026-12-31", "The **first** cut.");
    await createMilestone(project, "Beta");
    await createMilestone(project, "Dropped");
    await createMilestone(project, "Über");
    await updateTicket(project, 1, { milestone: "alpha" });
    await updateTicket(project, 2, { milestone: "beta" });
    await updateTicket(project, 3, { milestone: "dropped" });
    await deleteMilestone(project, "Dropped");
    await moveMilestone(project, "über", "before", "Alpha");
    await renameMilestone(project, "Beta", "Beta 2");

    await createPlan(project, {
      name: "Launch",
      description: "Ship it.\n\n- then rest",
      lanes: "assignee",
      include: { tickets: [3], milestones: ["Alpha", "über"] },
      exclude: { tickets: [2] },
    });
    await createPlan(project, { name: "Gone", include: { tickets: [1] } });
    await createPlan(project, { name: "Rest", exclude: { milestones: ["Beta 2"] } });
    await updatePlan(project, "rest", { include: { tickets: [1] } });
    await renamePlan(project, "Rest", "Ärger");
    await deletePlan(project, "Gone");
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
    found = [await listFolders(project), await readAllPages(project)];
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
  test("a dump loaded into another data folder lists the same tickets, statuses, folders and pages", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    const cwd = workFolder();

    const dumped = reload(["dump", file, "--project", "demo"], source.home, cwd);
    expect(dumped).toMatchObject({ exitCode: 0, stderr: "" });
    expect(statSync(file).mode & 0o777).toBe(0o600);
    const data = await Bun.file(file).json();
    expect(data.version).toBe(7);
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
    });
    for (const milestone of data.milestones) expect(milestone.etag).toMatch(/^[A-Za-z0-9]{6}$/);
    expect(data.plans).toEqual([
      {
        id: 1,
        name: "Launch",
        description: "Ship it.\n\n- then rest",
        lanes: "assignee",
        etag: expect.stringMatching(/^[A-Za-z0-9]{6}$/),
        include: { tickets: [3], milestones: [1, 4] },
        exclude: { tickets: [2], milestones: [] },
      },
      {
        id: 3,
        name: "Ärger",
        description: null,
        lanes: "none",
        etag: expect.stringMatching(/^[A-Za-z0-9]{6}$/),
        include: { tickets: [1], milestones: [] },
        exclude: { tickets: [], milestones: [2] },
      },
    ]);

    const target = freshHome();
    const loaded = reload(["load", file], target, cwd);
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(listTree(cwd)).toEqual([]);

    const before = await listings(source.home);
    expect(await listings(target)).toEqual(before);
    expect(before[0]).toContain('"Write help"');
    const pages = await pagesOf(source.home);
    expect(await pagesOf(target)).toEqual(pages);
    expect(JSON.stringify(pages)).toContain("Journal/Linux");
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
        include: { tickets: [3], milestones: ["Über", "Alpha"] },
        exclude: { tickets: [2], milestones: [] },
        tickets: 2,
        complete: 1,
      },
      { name: "Ärger", exclude: { tickets: [], milestones: ["Beta 2"] }, tickets: 1 },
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
    expect(refused.stderr).toContain("its version is 0; this script reads 1, 2, 3, 4, 5, 6 and 7");
  });

  test("load takes a dump written before folders and pages, as a project with none", async () => {
    const target = freshHome();
    const loaded = reload(["load", join(FIXTURES, "v1-dump.json")], target, workFolder());
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    const expected = await Bun.file(join(FIXTURES, "v1-listings.json")).json();
    const [tickets, statuses, tags] = (await listings(target)).map((text) => JSON.parse(text));
    expect({ tickets, statuses, tags }).toEqual(expected);
    expect(await pagesOf(target)).toEqual([[], []]);
    expect(await commentsOf(target)).toEqual([[], [], [], []]);
    expect(await milestonesOf(target)).toEqual([
      [],
      [
        [3, null],
        [1, null],
        [2, null],
      ],
    ]);
    expect(await plansOf(target)).toEqual([]);
    await withHandle(target, async (project) => {
      expect((await createPage(project, { name: "First" })).id).toBe(1);
      expect((await addTicketComment(project, 1, "First")).id).toBe(1);
      expect((await createMilestone(project, "First")).id).toBe(1);
      expect((await createPlan(project, { name: "First" })).id).toBe(1);
    });
    const created = ok(
      await run(["ticket", "create", "--title", "Next", "--json", "--project", "demo"], {
        home: target,
        cwd: workFolder(),
      }),
    );
    expect(created).toMatchObject({ id: 5 });
  });

  /** The source's dump, written again as an earlier format without what it lacks. */
  async function olderDump(source: Place, version: 2 | 3 | 4 | 5 | 6): Promise<string> {
    const v7File = join(workFolder(), "v7.json");
    expect(reload(["dump", v7File], source.home, source.cwd).exitCode).toBe(0);
    const v7 = await Bun.file(v7File).json();
    const undescribed = (rows: Record<string, unknown>[]) =>
      rows.map(({ description: _, ...row }) => row);
    const v6Full = {
      ...v7,
      version: 6,
      milestones: undescribed(v7.milestones),
      plans: undescribed(v7.plans),
    };
    if (version === 6) {
      const file = join(workFolder(), "v6.json");
      await Bun.write(file, JSON.stringify(v6Full));
      return file;
    }
    const { plans: _p, ...v6 } = v6Full;
    const { plan: _ps, ...v5Sequences } = v6.sequences;
    const v5 = { ...v6, version: 5, sequences: v5Sequences };
    const file = join(workFolder(), `v${version}.json`);
    if (version === 5) {
      await Bun.write(file, JSON.stringify(v5));
      return file;
    }
    const v4 = {
      ...v5,
      version: 4,
      milestones: v5.milestones.map(
        ({ etag: _, ...milestone }: Record<string, unknown>) => milestone,
      ),
    };
    if (version === 4) {
      await Bun.write(file, JSON.stringify(v4));
      return file;
    }
    const { milestones: _m, ...v3 } = v4;
    const { milestone: _s, ...v3Sequences } = v4.sequences;
    v3.tickets = v4.tickets.map(({ milestoneId: _, ...ticket }: Record<string, unknown>) => ticket);
    v3.sequences = v3Sequences;
    let older = { ...v3, version };
    if (version === 2) {
      const { pageThreads: _pt, ticketComments: _tc, ...v2 } = older;
      const {
        page_thread: _s1,
        page_comment: _s2,
        ticket_comment: _s3,
        ...v2Sequences
      } = v3Sequences;
      older = { ...v2, sequences: v2Sequences };
    }
    await Bun.write(file, JSON.stringify(older));
    return file;
  }

  test("load takes a format 2 dump written before comments, as a project with none", async () => {
    const source = await newProject();
    await build(source);
    const v2File = await olderDump(source, 2);

    const target = freshHome();
    const loaded = reload(["load", v2File], target, workFolder());
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(await pagesOf(target)).toEqual(await pagesOf(source.home));
    expect(await commentsOf(target)).toEqual([[], [], [], []]);
    await withHandle(target, async (project) => {
      const thread = await createPageThread(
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
        "First thread",
      );
      expect(thread.id).toBe(1);
      expect((await addTicketComment(project, 1, "First comment")).id).toBe(1);
    });
  });

  test("load takes a format 3 dump written before milestones, as a project with none", async () => {
    const source = await newProject();
    await build(source);
    const v3File = await olderDump(source, 3);

    const target = freshHome();
    const loaded = reload(["load", v3File], target, workFolder());
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(await pagesOf(target)).toEqual(await pagesOf(source.home));
    expect(await commentsOf(target)).toEqual(await commentsOf(source.home));
    expect(await milestonesOf(target)).toEqual([
      [],
      [
        [3, null],
        [1, null],
        [2, null],
      ],
    ]);
    await withHandle(target, async (project) => {
      expect((await createMilestone(project, "First")).id).toBe(1);
    });
  });

  test("load takes a format 4 dump written before milestone etags, giving each milestone a new one", async () => {
    const source = await newProject();
    await build(source);
    const v4File = await olderDump(source, 4);
    expect(JSON.stringify((await Bun.file(v4File).json()).milestones)).not.toContain("etag");

    const target = freshHome();
    const loaded = reload(["load", v4File], target, workFolder());
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(await listings(target)).toEqual(await listings(source.home));
    const etagless = (found: unknown) => {
      const [milestones, tickets] = found as [{ etag: string }[], unknown];
      return [milestones.map(({ etag: _, ...rest }) => ({ ...rest, description: null })), tickets];
    };
    const [before, after] = [await milestonesOf(source.home), await milestonesOf(target)];
    expect(etagless(after)).toEqual(etagless(before));
    const etags = (after as [{ etag: string }[]])[0].map((m) => m.etag);
    expect(etags).toHaveLength(3);
    for (const etag of etags) expect(etag).toMatch(/^[A-Za-z0-9]{6}$/);
    await withHandle(target, async (project) => {
      expect((await createMilestone(project, "Later")).id).toBe(5);
    });
  });

  test("load takes a format 5 dump written before plans, as a project with none", async () => {
    const source = await newProject();
    await build(source);
    const v5File = await olderDump(source, 5);
    expect(await Bun.file(v5File).json()).not.toHaveProperty("plans");

    const target = freshHome();
    const loaded = reload(["load", v5File], target, workFolder());
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(await listings(target)).toEqual(await listings(source.home));
    const [milestones, tickets] = (await milestonesOf(source.home)) as [
      Record<string, unknown>[],
      unknown,
    ];
    expect(await milestonesOf(target)).toEqual([
      milestones.map((milestone) => ({ ...milestone, description: null })),
      tickets,
    ]);
    expect(await pagesOf(target)).toEqual(await pagesOf(source.home));
    expect(await plansOf(target)).toEqual([]);
    await withHandle(target, async (project) => {
      expect((await createPlan(project, { name: "First" })).id).toBe(1);
    });
  });

  test("load takes a format 6 dump written before descriptions, with every one null", async () => {
    const source = await newProject();
    await build(source);
    const v6File = await olderDump(source, 6);
    const target = freshHome();
    const loaded = reload(["load", v6File], target, workFolder());
    expect(loaded).toMatchObject({ exitCode: 0, stderr: "" });
    expect(await listings(target)).toEqual(await listings(source.home));
    const undescribed = (found: unknown) =>
      (found as Record<string, unknown>[]).map((row) => ({ ...row, description: null }));
    const [milestones, tickets] = (await milestonesOf(target)) as [unknown, unknown];
    const [sourceMilestones, sourceTickets] = (await milestonesOf(source.home)) as [
      unknown,
      unknown,
    ];
    expect(milestones).toEqual(undescribed(sourceMilestones));
    expect(tickets).toEqual(sourceTickets);
    expect(await plansOf(target)).toEqual(undescribed(await plansOf(source.home)));
  });

  test("load --name gives the loaded project another name", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    expect(reload(["dump", file], source.home, source.cwd).exitCode).toBe(0);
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

  describe("load refuses a broken dump and leaves nothing behind", async () => {
    const source = await newProject();
    await build(source);
    const file = join(workFolder(), "demo.json");
    expect(reload(["dump", file], source.home, source.cwd).exitCode).toBe(0);
    const good = await Bun.file(file).json();

    type Change = (dump: typeof good) => void;
    const cases: [string, Change, string][] = [
      [
        "a second fixed status",
        (d) => (d.statuses[1].isFixed = true),
        "it needs exactly one fixed status, in the backlog category",
      ],
      [
        "no starting status",
        (d) => {
          for (const status of d.statuses) status.isStarting = false;
        },
        "it needs exactly one starting status",
      ],
      [
        "a ticket id of 0",
        (d) => (d.tickets[0].id = 0),
        "tickets[0].id is missing or has the wrong type",
      ],
      [
        "a malformed rank",
        (d) => (d.tickets[0].rank = "!"),
        "ticket 1 has a rank that is not a valid key",
      ],
      ["a malformed etag", (d) => (d.tickets[0].etag = "x"), "ticket 1 has a malformed etag"],
      [
        "a cycle",
        (d) => (d.tickets[0].dependsOn = [3]),
        "ticket 1 cannot depend on ticket 3: it would make the cycle 1 -> 3 -> 1",
      ],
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
        "folder 2 is in folder 99, which the dump lacks",
      ],
      [
        "two sibling folders named apart only by case",
        (d) => (d.folders[3].name = "guide"),
        "folders 1 and 4 have the same name in one folder",
      ],
      [
        "a folder name with a slash",
        (d) => (d.folders[0].name = "a/b"),
        "folder 1: a folder name cannot contain /, |, [ or ]",
      ],
      [
        "two pages named apart only by case outside ASCII",
        (d) => (d.pages[0].name = "ärger"),
        "pages 1 and 2 have the same name",
      ],
      [
        "a page name starting with #",
        (d) => (d.pages[0].name = "#1"),
        "page 1: a page name cannot start with #",
      ],
      [
        "a page in a folder the dump lacks",
        (d) => (d.pages[0].folderId = 99),
        "page 1 is in folder 99, which the dump lacks",
      ],
      [
        "an empty page body",
        (d) => (d.pages[0].body = ""),
        "page 1 has an empty body rather than null",
      ],
      ["a malformed page etag", (d) => (d.pages[0].etag = "x"), "page 1 has a malformed etag"],
      [
        "an empty milestone description",
        (d) => (d.milestones[0].description = ""),
        `milestone ${good.milestones[0].id} has an empty description rather than null`,
      ],
      [
        "a plan description that is not text",
        (d) => (d.plans[0].description = 1),
        "plans[0].description is missing or has the wrong type",
      ],
      [
        "two tickets with one rank",
        (d) => (d.tickets[1].rank = d.tickets[0].rank),
        "its rows do not fit the database: UNIQUE constraint failed: ticket.rank",
      ],
      [
        "a page thread on a page the dump lacks",
        (d) => (d.pageThreads[0].pageId = 99),
        "page thread 1 is on page 99, which the dump lacks",
      ],
      [
        "a page thread with no anchors",
        (d) => (d.pageThreads[0].anchors = []),
        "page thread 1: a comment thread needs at least one anchor",
      ],
      [
        "a page thread with no comments",
        (d) => (d.pageThreads[0].comments = []),
        "page thread 1 has no comments",
      ],
      [
        "a page comment with a blank body",
        (d) => (d.pageThreads[0].comments[0].body = "   "),
        "page comment 1: a comment body cannot be empty",
      ],
      [
        "a page comment with an empty author string",
        (d) => (d.pageThreads[0].comments[0].author = ""),
        "page comment 1 has an empty author rather than null",
      ],
      [
        "two page comments with the same id",
        (d) => (d.pageThreads[1].comments[0].id = d.pageThreads[0].comments[0].id),
        "two page comments have the id 1",
      ],
      [
        "a ticket comment on a ticket the dump lacks",
        (d) => (d.ticketComments[0].ticketId = 99),
        "ticket comment 1 is on ticket 99, which the dump lacks",
      ],
      [
        "a ticket comment with a blank body",
        (d) => (d.ticketComments[0].body = ""),
        "ticket comment 1: a comment body cannot be empty",
      ],
      [
        "two milestones named apart only by case outside ASCII",
        (d) => (d.milestones[0].name = "über"),
        "milestones 1 and 4 have the same name",
      ],
      [
        "a blank milestone name",
        (d) => (d.milestones[0].name = " "),
        "milestone 1: a milestone name cannot be blank",
      ],
      [
        "a milestone date that is not a real day",
        (d) => (d.milestones[0].date = "2026-02-30"),
        "milestone 1 has a date that is not a real day",
      ],
      [
        "milestone positions that are not 0 to n - 1",
        (d) => (d.milestones[0].position = 5),
        "the milestone positions are not 0 to n - 1",
      ],
      [
        "a malformed milestone etag",
        (d) => (d.milestones[0].etag = "abc"),
        "milestone 1 has a malformed etag",
      ],
      [
        "a ticket in a milestone the dump lacks",
        (d) => (d.tickets[0].milestoneId = 99),
        "ticket 1 is in milestone 99, which the dump lacks",
      ],
      [
        "two plans named apart only by case outside ASCII",
        (d) => (d.plans[0].name = "ärger"),
        "plans 1 and 3 have the same name",
      ],
      [
        "a plan name holding a control character",
        (d) => (d.plans[0].name = "a\tb"),
        "plan 1: a plan name cannot contain a control character",
      ],
      [
        "plan lanes of an unknown kind",
        (d) => (d.plans[0].lanes = "status"),
        "plan 1 has lanes of an unknown kind",
      ],
      ["a malformed plan etag", (d) => (d.plans[0].etag = ""), "plan 1 has a malformed etag"],
      [
        "a plan listing a ticket the dump lacks",
        (d) => (d.plans[0].exclude.tickets = [99]),
        "plan 1 lists ticket 99, which the dump lacks",
      ],
      [
        "a plan listing a milestone the dump lacks",
        (d) => (d.plans[1].include.milestones = [99]),
        "plan 3 lists milestone 99, which the dump lacks",
      ],
      [
        "a plan including and excluding one ticket",
        (d) => (d.plans[0].exclude.tickets = [2, 3]),
        "plan 1 lists ticket 3 twice",
      ],
      [
        "a plan listing a milestone twice",
        (d) => (d.plans[1].exclude.milestones = [2, 2]),
        "plan 3 lists milestone 2 twice",
      ],
      [
        "plan lists that are not lists of ids",
        (d) => (d.plans[0].include = { tickets: [3] }),
        "plans[0].include is missing or has the wrong type",
      ],
      [
        "a ticket comment with an empty author string",
        (d) => (d.ticketComments[0].author = ""),
        "ticket comment 1 has an empty author rather than null",
      ],
    ];
    for (const [name, change, message] of cases) {
      test(name, async () => {
        const broken = structuredClone(good);
        change(broken);
        const path = join(workFolder(), "broken.json");
        await Bun.write(path, JSON.stringify(broken));
        const home = freshHome();
        const refused = reload(["load", path], home, workFolder());
        expect(refused.exitCode).toBe(1);
        expect(refused.stderr).toBe(`dev-reload: the dump file is not valid: ${message}\n`);
        expect(projectFolders(home)).toEqual([]);
        expect(registryOf(home).projects).toEqual([]);
      });
    }
  });

  test("load reports a file it cannot read", () => {
    const folder = workFolder();
    const refused = reload(["load", folder], freshHome(), workFolder());
    expect(refused.exitCode).toBe(1);
    expect(refused.stderr).toBe(`dev-reload: ${folder} could not be read: EISDIR\n`);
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
