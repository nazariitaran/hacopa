import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import {
  findMilestoneProblems,
  findTrackingProblems,
  milestoneOf,
  parseMilestones,
  parseTaskTable,
  type TrackedTicket,
} from "../../scripts/check-tracking.ts";
import { ok, type Place, run } from "../cli/project-calls.ts";
import { freshHome, repoWithWorktree } from "../workspace.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/check-tracking.ts");
const LIVE_PLAN = join(import.meta.dir, "../../docs/v0.1-plan.md");

const PLAN = [
  "# The plan",
  "",
  "## 3. Tasks at a glance",
  "",
  "| Task | What | Depends on | Days |",
  "| --- | --- | --- | --- |",
  "| M0-1 | Scaffold | none | 0.5 |",
  "| M1-1 | Store | M0-1 | 1 |",
  "| M1-2 | Commands | M0-1 | 1 |",
  "| M1-3 | Output | M1-1, M1-2 | 1 |",
  "| M2-1 | Shell | M1-3 | 2 |",
  "",
  "## 4. Order and parallel work",
  "",
  "| M9-9 | not a task of the table | none | 1 |",
  "",
  "## 5. Milestone 0: groundwork",
  "",
  "## 6. Milestone 1: core",
  "",
  "## 7. Milestones 2 in outline",
  "",
  "### Milestone 2: shell",
].join("\n");

const GROUNDWORK = "Milestone 0: groundwork";
const CORE = "Milestone 1: core";
const SHELL = "Milestone 2: shell";

function ticket(
  id: number,
  title: string,
  milestone: string | null,
  dependsOn: number[] = [],
  more: Partial<TrackedTicket> = {},
): TrackedTicket {
  return { id, title, tags: [], milestone, dependsOn, category: "unstarted", ...more };
}

describe("reading the plan", () => {
  test("takes the rows of the task table's section only", () => {
    expect(parseTaskTable(PLAN)).toEqual([
      { id: "M0-1", dependsOn: [] },
      { id: "M1-1", dependsOn: ["M0-1"] },
      { id: "M1-2", dependsOn: ["M0-1"] },
      { id: "M1-3", dependsOn: ["M1-1", "M1-2"] },
      { id: "M2-1", dependsOn: ["M1-3"] },
    ]);
    expect(() => parseTaskTable("# A plan with no table\n")).toThrow("Tasks at a glance");
  });

  test("names each milestone from its heading, at either level", () => {
    const milestones = parseMilestones(PLAN);
    expect(milestones).toEqual(
      new Map([
        [0, GROUNDWORK],
        [1, CORE],
        [2, SHELL],
      ]),
    );
    expect(milestoneOf("M1-3", milestones)).toBe(CORE);
    expect(() => milestoneOf("M10-1", milestones)).toThrow("milestone 10");
    const twice = "## 5. Milestone 7: plans\n\n### Milestone 7: plans\n\n### Milestone 7: graphs\n";
    expect(() => parseMilestones(twice)).toThrow("Milestone 7: graphs");
  });
});

describe("comparing tickets with the plan", () => {
  const tasks = parseTaskTable(PLAN);
  const milestones = parseMilestones(PLAN);

  test("one ticket per task, in its milestone with its dependencies, passes; an untitled Backlog idea is skipped", () => {
    const tickets = [
      ticket(1, "M0-1 Scaffold", GROUNDWORK),
      ticket(2, "M1-1 Store", CORE, [1]),
      ticket(3, "M1-2 Commands", CORE, [1]),
      ticket(4, "M1-3 Output", CORE, [3, 2], { category: "complete" }),
      ticket(5, "M2-1 Shell", SHELL, [4]),
      ticket(6, "Future polish", null, [], { category: "backlog" }),
    ];
    expect(findTrackingProblems(tasks, milestones, tickets)).toEqual([]);
  });

  test("reports each mismatch", () => {
    const tickets = [
      ticket(1, "M0-1 Scaffold", GROUNDWORK, [], { tags: ["m0"] }),
      ticket(2, "M1-1 Store", null, [1]),
      ticket(3, "M1-2 Commands", GROUNDWORK, [1]),
      ticket(4, "M1-3 Output", CORE, [2]),
      ticket(7, "M1-2 Again", CORE, [1]),
      ticket(8, "Unplanned work", null),
      ticket(9, "Parked idea", null, [], { category: "backlog", tags: ["M5"] }),
    ];
    expect(findTrackingProblems(tasks, milestones, tickets).sort()).toEqual(
      [
        'ticket 1 "M0-1 Scaffold" has the milestone tags m0',
        `M1-1: ticket 2 is in no milestone; expected "${CORE}"`,
        "M1-2: 2 tickets (3, 7)",
        `M1-2: ticket 3 is in "${GROUNDWORK}"; expected "${CORE}"`,
        "M1-3: ticket 4 depends on M1-1; the plan has M1-1, M1-2",
        "M2-1: no ticket",
        'ticket 8 "Unplanned work" is no task of the plan',
        'ticket 9 "Parked idea" has the milestone tags M5',
      ].sort(),
    );
  });

  test("the project's milestones are the plan's, in its order and undated", () => {
    const undated = (name: string) => ({ name, date: null });
    expect(findMilestoneProblems(milestones, [GROUNDWORK, CORE, SHELL].map(undated))).toEqual([]);
    expect(
      findMilestoneProblems(milestones, [
        undated(CORE),
        { name: GROUNDWORK, date: "2027-01-15" },
        undated("Stretch goals"),
      ]).sort(),
    ).toEqual(
      [
        `milestone "${GROUNDWORK}" has the date 2027-01-15; the plan's have none`,
        'milestone "Stretch goals" is no milestone of the plan',
        `no milestone "${SHELL}"`,
        "the plan's milestones are in the order 1, 0 by number",
      ].sort(),
    );
  });
});

function checkTracking(home: string, cwd: string) {
  const result = Bun.spawnSync([process.execPath, SCRIPT], {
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

async function call(place: Place, ...argv: string[]): Promise<{ id: number }> {
  return ok(await run([...argv, "--json"], place)) as { id: number };
}

/** The live plan's milestones, and one ticket per task in its milestone with its dependencies. */
async function trackLivePlan(place: Place): Promise<Map<string, number>> {
  const plan = await Bun.file(LIVE_PLAN).text();
  const milestones = parseMilestones(plan);
  for (const name of milestones.values()) await call(place, "milestone", "create", name);
  const tasks = parseTaskTable(plan);
  const ids = new Map<string, number>();
  for (const task of tasks) {
    const created = await call(
      place,
      ...["ticket", "create", "--title", `${task.id} Task`],
      ...["--milestone", milestoneOf(task.id, milestones)],
    );
    ids.set(task.id, created.id);
  }
  for (const task of tasks) {
    if (task.dependsOn.length === 0) continue;
    const deps = task.dependsOn.map((id) => ids.get(id)).join(",");
    await call(place, "ticket", "update", String(ids.get(task.id)), "--depends-on", deps);
  }
  return ids;
}

test("the script finds the project from a checkout and its linked worktree, and fails on a mismatch", async () => {
  const { main, wt } = repoWithWorktree();
  const place = { home: freshHome(), cwd: main };
  ok(await run(["init", "--name", "demo", "--json"], place));
  const ids = await trackLivePlan(place);
  for (const cwd of [main, wt]) {
    const passed = checkTracking(place.home, cwd);
    expect(passed).toMatchObject({ exitCode: 0, stderr: "" });
    expect(passed.stdout).toStartWith("check-tracking: ok");
  }

  const [task, id] = [...ids][0] ?? ["", 0];
  await call(place, "ticket", "delete", String(id));
  const failed = checkTracking(place.home, main);
  expect(failed).toMatchObject({ exitCode: 1, stdout: "" });
  expect(failed.stderr).toContain(`check-tracking: ${task}: no ticket\n`);
});
