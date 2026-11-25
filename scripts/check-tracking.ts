// Compares a project's tickets with docs/v0.1-plan.md: one ticket per task of the table in
// section 3, titled with the task id and a space, with the task's dependsOn, in the milestone named
// after the plan's heading for it; no ticket with a milestone tag such as m1; and the project's
// milestones exactly the plan's, in the plan's order, with no dates.
// The tickets and milestones come from `hacopa ticket list --json` and `hacopa milestone list
// --json`, run from this checkout with the caller's environment and working directory.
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
const MILESTONE_HEADING = /^#{2,3} (?:\d+\. )?(Milestone (\d+): .+)$/;

export interface Task {
  readonly id: string;
  readonly dependsOn: readonly string[];
}

export interface TrackedTicket {
  readonly id: number;
  readonly title: string;
  readonly category?: string;
  readonly tags: readonly string[];
  readonly milestone: string | null;
  readonly dependsOn: readonly number[];
}

/** A milestone of `hacopa milestone list --json`, which lists them in order. */
export interface TrackedMilestone {
  readonly name: string;
  readonly date: string | null;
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

/** Each milestone's name by its number, from headings such as `## 7. Milestone 2: TUI shell`. */
export function parseMilestones(plan: string): Map<number, string> {
  const milestones = new Map<number, string>();
  for (const line of plan.split("\n")) {
    const match = MILESTONE_HEADING.exec(line);
    if (match === null) continue;
    const [, name = "", number = ""] = match;
    const known = milestones.get(Number(number));
    if (known !== undefined && known !== name) {
      throw new Error(`the plan names milestone ${number} both "${known}" and "${name}"`);
    }
    milestones.set(Number(number), name);
  }
  return milestones;
}

/** `M1-4` is in milestone 1. */
export function milestoneOf(taskId: string, milestones: ReadonlyMap<number, string>): string {
  const number = Number(taskId.slice(1, taskId.indexOf("-")));
  const name = milestones.get(number);
  if (name === undefined) throw new Error(`the plan has no heading for milestone ${number}`);
  return name;
}

const list = (items: readonly string[]) => (items.length === 0 ? "none" : items.join(", "));
const quoted = (milestone: string | null) =>
  milestone === null ? "no milestone" : `"${milestone}"`;

/** One line per mismatch; none when the project's milestones are the plan's, in order, undated. */
export function findMilestoneProblems(
  planned: ReadonlyMap<number, string>,
  milestones: readonly TrackedMilestone[],
): string[] {
  const problems: string[] = [];
  const numberOf = new Map([...planned].map(([number, name]) => [name, number]));
  const order: number[] = [];
  for (const milestone of milestones) {
    const number = numberOf.get(milestone.name);
    if (number === undefined) {
      problems.push(`milestone "${milestone.name}" is no milestone of the plan`);
    } else {
      order.push(number);
    }
    if (milestone.date !== null) {
      problems.push(
        `milestone "${milestone.name}" has the date ${milestone.date}; the plan's have none`,
      );
    }
  }
  for (const [number, name] of planned) {
    if (!order.includes(number)) problems.push(`no milestone "${name}"`);
  }
  if (order.some((number, i) => i > 0 && number < (order[i - 1] ?? number))) {
    problems.push(`the plan's milestones are in the order ${order.join(", ")} by number`);
  }
  return problems;
}

/** One line per mismatch; none when the tickets match the table. */
export function findTrackingProblems(
  tasks: readonly Task[],
  milestones: ReadonlyMap<number, string>,
  tickets: readonly TrackedTicket[],
): string[] {
  const problems: string[] = [];
  const planned = new Set(tasks.map((task) => task.id));
  const taskOf = new Map<number, string>();
  const ticketsOf = new Map<string, TrackedTicket[]>();
  for (const ticket of tickets) {
    const tags = ticket.tags.filter((tag) => MILESTONE_TAG.test(tag));
    if (tags.length > 0) {
      problems.push(`ticket ${ticket.id} "${ticket.title}" has the milestone tags ${list(tags)}`);
    }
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
      const milestone = milestoneOf(task.id, milestones);
      if (ticket.milestone !== milestone) {
        problems.push(
          `${task.id}: ticket ${ticket.id} is in ${quoted(ticket.milestone)}; expected "${milestone}"`,
        );
      }
    }
  }
  return problems;
}

async function readList<T>(command: string, project: string | undefined): Promise<T[]> {
  const argv = [process.execPath, MAIN, command, "list", "--json"];
  if (project !== undefined) argv.push("--project", project);
  const child = Bun.spawn(argv, { env: process.env, stdout: "pipe", stderr: "pipe" });
  const [stdout, stderr, exitCode] = await Promise.all([
    new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited,
  ]);
  if (exitCode !== 0) {
    console.error(sanitize(`check-tracking: hacopa ${command} list failed: ${stderr.trim()}`));
    process.exit(1);
  }
  return JSON.parse(stdout) as T[];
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
  const plan = await Bun.file(PLAN).text();
  const tasks = parseTaskTable(plan);
  const milestones = parseMilestones(plan);
  const problems = [
    ...findMilestoneProblems(milestones, await readList<TrackedMilestone>("milestone", project)),
    ...findTrackingProblems(tasks, milestones, await readList<TrackedTicket>("ticket", project)),
  ];
  if (problems.length > 0) {
    // Titles, tags and milestone names are stored text, which can hold anything a terminal acts on.
    for (const problem of problems) console.error(sanitize(`check-tracking: ${problem}`));
    process.exit(1);
  }
  console.log(
    `check-tracking: ok, one ticket for each of the ${tasks.length} tasks, in the plan's ${milestones.size} milestones`,
  );
}
