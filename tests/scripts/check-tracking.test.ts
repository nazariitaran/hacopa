import { describe, expect, test } from "bun:test";
import { join } from "node:path";
import { milestoneTag, parseTaskTable } from "../../scripts/check-tracking.ts";
import { newProject, ok, type Place, run } from "../cli/project-calls.ts";
import { freshHome, repoWithWorktree, workFolder } from "../workspace.ts";

const SCRIPT = join(import.meta.dir, "../../scripts/check-tracking.ts");
const PLAN = join(import.meta.dir, "../../docs/v0.1-plan.md");

function checkTracking(home: string, cwd = workFolder(), args = ["--project", "demo"]) {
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

async function call(place: Place, ...argv: string[]): Promise<{ id: number }> {
  return ok(await run([...argv, "--json"], place)) as { id: number };
}

/** One ticket per task of the plan, and each task id's ticket id. */
async function trackPlan(place: Place): Promise<Map<string, number>> {
  const tasks = parseTaskTable(await Bun.file(PLAN).text());
  const ids = new Map<string, number>();
  for (const task of tasks) {
    const ticket = await call(
      place,
      ...["ticket", "create", "--title", `${task.id} Task`, "--tag", milestoneTag(task.id)],
      ...["--tag", "planned"],
    );
    ids.set(task.id, ticket.id);
  }
  for (const task of tasks) {
    if (task.dependsOn.length === 0) continue;
    const deps = task.dependsOn.map((id) => ids.get(id)).join(",");
    await call(place, "ticket", "update", String(ids.get(task.id)), "--depends-on", deps);
  }
  return ids;
}

describe("check-tracking", () => {
  test("reads every row of the plan's table", async () => {
    const tasks = parseTaskTable(await Bun.file(PLAN).text());
    expect(tasks[0]).toEqual({ id: "M0-1", dependsOn: [] });
    expect(tasks.find((task) => task.id === "M1-13")?.dependsOn).toEqual([
      "M1-8",
      "M1-10",
      "M1-11",
      "M1-12",
    ]);
    expect(new Set(tasks.map((task) => task.id)).size).toBe(tasks.length);
  });

  test("passes the plan's tickets and reports each mismatch", async () => {
    const place = await newProject();
    const ids = await trackPlan(place);
    // Statuses other than a new project's do not matter to the check.
    await call(place, "status", "rename", "To do", "Todo");
    await call(place, "status", "add", "Won't do", "--category", "complete");
    await call(place, "ticket", "update", String(ids.get("M1-1")), "--status", "Won't do");
    // Unplanned ideas parked in Backlog do not fail the check.
    await call(place, "ticket", "create", "--title", "Future UI polish", "--status", "Backlog");
    const passed = checkTracking(place.home);
    expect(passed).toMatchObject({ exitCode: 0, stderr: "" });
    expect(passed.stdout).toStartWith("check-tracking: ok");

    const id = (task: string) => String(ids.get(task));
    await call(place, "ticket", "delete", id("M3-8"));
    await call(place, "ticket", "update", id("M1-4"), "--depends-on", id("M1-2"));
    await call(place, "ticket", "update", id("M2-1"), "--add-tag", "m1");
    await call(place, "ticket", "update", id("M2-2"), "--remove-tag", "m2");
    const extra = await call(place, "ticket", "create", "--title", "Unplanned work");
    await call(
      place,
      ...["ticket", "create", "--title", "M1-9 Again", "--tag", "m1"],
      ...["--depends-on", id("M1-8")],
    );

    const failed = checkTracking(place.home);
    expect(failed.exitCode).toBe(1);
    expect(failed.stdout).toBe("");
    expect(failed.stderr.trimEnd().split("\n").sort()).toEqual(
      [
        `check-tracking: ticket ${extra.id} "Unplanned work" is no task of the plan`,
        `check-tracking: M1-9: 2 tickets (${id("M1-9")}, ${extra.id + 1})`,
        `check-tracking: M1-4: ticket ${id("M1-4")} depends on M1-2; the plan has M1-2, M1-3`,
        `check-tracking: M2-1: ticket ${id("M2-1")} has the milestone tags m1, m2; expected m2`,
        `check-tracking: M2-2: ticket ${id("M2-2")} has the milestone tags none; expected m2`,
        "check-tracking: M3-8: no ticket",
      ].sort(),
    );
  });

  test("finds the project from a registered checkout and from its linked worktree", async () => {
    const { main, wt } = repoWithWorktree();
    const place = { home: freshHome(), cwd: main };
    ok(await run(["init", "--name", "demo", "--json"], place));
    await trackPlan(place);
    for (const cwd of [main, wt]) {
      expect(checkTracking(place.home, cwd, [])).toMatchObject({ exitCode: 0, stderr: "" });
    }
  });
});
