// Compares a project's tickets with the task table in docs/v0.1-plan.md, section 3: one ticket per
// task, titled with the task id and a space, with the task's dependsOn and its milestone's tag.
// The tickets come from `hacopa ticket list --json` run from this checkout, with the caller's
// environment and working directory.
//
// Usage: bun scripts/check-tracking.ts [--project <name>]
import { join } from "node:path";
import { parseArgs } from "node:util";
import { sanitize } from "../src/core/sanitize.ts";

const PLAN = join(import.meta.dir, "../docs/v0.1-plan.md");
const MAIN = join(import.meta.dir, "../src/main.ts");
const TABLE_HEADING = "## 3. Tasks at a glance";
const TASK_ID = /^M\d+-\d+$/;
const TITLE_ID = /^(M\d+-\d+) /;
const MILESTONE_TAG = /^m\d+$/i;

export interface Task {
  readonly id: string;
  readonly dependsOn: readonly string[];
}

export interface TrackedTicket {
  readonly id: number;
  readonly title: string;
  readonly category?: string;
  readonly tags: readonly string[];
  readonly dependsOn: readonly number[];
}

/** The rows of the section's table. */
export function parseTaskTable(plan: string): Task[] {
  const start = plan.indexOf(`\n${TABLE_HEADING}\n`);
  if (start === -1) throw new Error(`the plan has no "${TABLE_HEADING}" section`);
  const section = plan.slice(start + 1).split(/\n## /)[0] ?? "";
  const tasks: Task[] = [];
  for (const line of section.split("\n")) {
    const cells = line.split("|").map((cell) => cell.trim());
    const [, id, , dependsOn] = cells;
    if (id === undefined || !TASK_ID.test(id) || dependsOn === undefined) continue;
    tasks.push({ id, dependsOn: dependsOn === "none" ? [] : dependsOn.split(/,\s*/) });
  }
  if (tasks.length === 0) throw new Error(`the "${TABLE_HEADING}" section has no task rows`);
  return tasks;
}

/** `M1-4` is in milestone 1, so its tag is `m1`. */
export function milestoneTag(taskId: string): string {
  return `m${taskId.slice(1, taskId.indexOf("-"))}`;
}

const list = (items: readonly string[]) => (items.length === 0 ? "none" : items.join(", "));

/** One line per mismatch; none when the tickets match the table. */
export function findTrackingProblems(
  tasks: readonly Task[],
  tickets: readonly TrackedTicket[],
): string[] {
  const problems: string[] = [];
  const planned = new Set(tasks.map((task) => task.id));
  const taskOf = new Map<number, string>();
  const ticketsOf = new Map<string, TrackedTicket[]>();
  for (const ticket of tickets) {
    const id = TITLE_ID.exec(ticket.title)?.[1];
    if (id === undefined && ticket.category === "backlog") continue;
    if (id === undefined || !planned.has(id)) {
      problems.push(`ticket ${ticket.id} "${ticket.title}" is no task of the plan`);
      continue;
    }
    taskOf.set(ticket.id, id);
    ticketsOf.set(id, [...(ticketsOf.get(id) ?? []), ticket]);
  }

  for (const task of tasks) {
    const found = ticketsOf.get(task.id) ?? [];
    if (found.length === 0) {
      problems.push(`${task.id}: no ticket`);
      continue;
    }
    if (found.length > 1) {
      problems.push(`${task.id}: ${found.length} tickets (${found.map((t) => t.id).join(", ")})`);
    }
    for (const ticket of found) {
      const dependsOn = ticket.dependsOn.map((id) => taskOf.get(id) ?? `ticket ${id}`).sort();
      const expected = [...task.dependsOn].sort();
      if (dependsOn.join("\n") !== expected.join("\n")) {
        problems.push(
          `${task.id}: ticket ${ticket.id} depends on ${list(dependsOn)}; the plan has ${list(expected)}`,
        );
      }
      const tags = ticket.tags.filter((tag) => MILESTONE_TAG.test(tag));
      const tag = milestoneTag(task.id);
      if (tags.length !== 1 || tags[0] !== tag) {
        problems.push(
          `${task.id}: ticket ${ticket.id} has the milestone tags ${list(tags)}; expected ${tag}`,
        );
      }
    }
  }
  return problems;
}

async function readTickets(project: string | undefined): Promise<TrackedTicket[]> {
  const argv = [process.execPath, MAIN, "ticket", "list", "--json"];
  if (project !== undefined) argv.push("--project", project);
  const child = Bun.spawn(argv, { env: process.env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    console.error(sanitize(`check-tracking: hacopa ticket list failed: ${stderr.trim()}`));
    process.exit(1);
  }
  return JSON.parse(stdout) as TrackedTicket[];
}

if (import.meta.main) {
  let project: string | undefined;
  try {
    ({ project } = parseArgs({
      args: process.argv.slice(2),
      options: { project: { type: "string" } },
    }).values);
  } catch (error) {
    console.error(sanitize(`check-tracking: ${(error as Error).message}`));
    console.error("usage: bun scripts/check-tracking.ts [--project <name>]");
    process.exit(2);
  }
  const tasks = parseTaskTable(await Bun.file(PLAN).text());
  const problems = findTrackingProblems(tasks, await readTickets(project));
  if (problems.length > 0) {
    // Titles and tags are stored text, which can hold anything a terminal would act on.
    for (const problem of problems) console.error(sanitize(`check-tracking: ${problem}`));
    process.exit(1);
  }
  console.log(`check-tracking: ok, one ticket for each of the ${tasks.length} tasks`);
}
