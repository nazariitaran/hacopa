// The sample project the site's screenshots show, made through the CLI in a data folder of its own.
import { join } from "node:path";

const MAIN = join(import.meta.dir, "../../src/main.ts");

export interface SamplePage {
  readonly name: string;
  readonly folder?: string;
  readonly body: string;
}

/** Runs hacopa in the folder with the data folder given; a failure ends the script. */
export function hacopa(cwd: string, home: string, args: readonly string[], stdin?: string): string {
  const run = Bun.spawnSync(["bun", MAIN, ...args, "--json"], {
    cwd,
    env: { ...process.env, HACOPA_HOME: home, NO_COLOR: "1" },
    stdin: stdin === undefined ? "ignore" : new TextEncoder().encode(stdin),
  });
  if (run.exitCode !== 0) {
    throw new Error(`hacopa ${args.join(" ")} failed: ${run.stderr.toString()}`);
  }
  return run.stdout.toString();
}

interface SampleTicket {
  readonly title: string;
  readonly status: string;
  readonly assignee: string;
  readonly tags?: readonly string[];
  readonly milestone?: string;
  readonly dependsOn?: readonly number[];
}

const TICKETS: readonly SampleTicket[] = [
  {
    title: "HTTP check runner",
    status: "Done",
    assignee: "maya",
    tags: ["core"],
    milestone: "MVP",
  },
  {
    title: "Results table in SQLite",
    status: "Done",
    assignee: "claude",
    tags: ["core"],
    milestone: "MVP",
  },
  {
    title: "TCP and TLS checks",
    status: "Done",
    assignee: "codex",
    tags: ["core"],
    milestone: "MVP",
    dependsOn: [1],
  },
  {
    title: "Retry with backoff before marking a check down",
    status: "In progress",
    assignee: "claude",
    tags: ["core"],
    milestone: "MVP",
    dependsOn: [1],
  },
  {
    title: "Email alerts",
    status: "In review",
    assignee: "codex",
    tags: ["alerts"],
    milestone: "MVP",
    dependsOn: [4],
  },
  {
    title: "Slack webhook alerts",
    status: "In progress",
    assignee: "codex",
    tags: ["alerts"],
    milestone: "MVP",
    dependsOn: [4],
  },
  {
    title: "Dashboard: uptime per check",
    status: "In progress",
    assignee: "maya",
    tags: ["ui"],
    milestone: "MVP",
    dependsOn: [2],
  },
  {
    title: "Install script with systemd unit",
    status: "Done",
    assignee: "maya",
    tags: ["ops"],
    milestone: "MVP",
  },
  {
    title: "Public status page",
    status: "To do",
    assignee: "maya",
    tags: ["ui"],
    milestone: "Public beta",
    dependsOn: [7],
  },
  {
    title: "Incident timeline",
    status: "To do",
    assignee: "codex",
    tags: ["ui"],
    milestone: "Public beta",
    dependsOn: [9],
  },
  {
    title: "Maintenance windows",
    status: "To do",
    assignee: "claude",
    tags: ["core"],
    milestone: "Public beta",
    dependsOn: [5, 6],
  },
  {
    title: "Docs site: getting started",
    status: "To do",
    assignee: "claude",
    tags: ["docs"],
    milestone: "Public beta",
    dependsOn: [8],
  },
  {
    title: "Beta announcement",
    status: "Backlog",
    assignee: "maya",
    tags: ["docs"],
    milestone: "Public beta",
    dependsOn: [10, 11, 12],
  },
  {
    title: "Flaky DNS check on IPv6 hosts",
    status: "In progress",
    assignee: "claude",
    tags: ["core", "bug"],
    milestone: "Public beta",
  },
];

/** Creates the project `beacon` in the folder: statuses, milestones, tickets, a plan and the pages. */
export function makeSampleProject(cwd: string, home: string, pages: readonly SamplePage[]): void {
  const run = (args: readonly string[], stdin?: string) => hacopa(cwd, home, args, stdin);
  run(["init", "--name", "beacon"]);
  run(["status", "add", "In review", "--category", "started"]);
  run(["status", "move", "In review", "--before", "Done"]);
  run(["milestone", "create", "MVP", "--date", "2027-01-29"]);
  run(["milestone", "create", "Public beta", "--date", "2027-03-31"]);
  for (const ticket of TICKETS) {
    const args = ["ticket", "create", "--title", ticket.title, "--assignee", ticket.assignee];
    for (const tag of ticket.tags ?? []) args.push("--tag", tag);
    if (ticket.milestone !== undefined) args.push("--milestone", ticket.milestone);
    if (ticket.dependsOn !== undefined) args.push("--depends-on", ticket.dependsOn.join(","));
    run(args);
  }
  TICKETS.forEach((ticket, index) => {
    run(["ticket", "update", String(index + 1), "--status", ticket.status]);
  });
  run([
    "plan",
    "create",
    "Beta launch",
    "--filter",
    'milestone = "Public beta"',
    "--lanes",
    "assignee",
  ]);
  for (const folder of new Set(pages.flatMap((page) => page.folder ?? []))) {
    run(["page-folder", "create", folder]);
  }
  for (const page of pages) {
    const args = ["page", "create", page.name, "--body", "-"];
    if (page.folder !== undefined) args.push("--folder", page.folder);
    run(args, page.body);
  }
}
