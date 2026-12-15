// The sample project the README's screenshots show, made through the CLI in a data folder of its own.
import { hacopa } from "../site-shots/project.ts";

interface SampleTicket {
  readonly title: string;
  readonly status: string;
  readonly tag: string;
  readonly assignee: string;
  readonly milestone?: string;
  readonly dependsOn?: readonly number[];
  readonly description?: string;
}

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\``;

const RETRY = `Mark a check down only after **3 failures in a row**. See [[architecture/Check runner|Check runner]] for where this sits in the loop.

- [x] Retry after 2 s, 4 s, then 8 s
- [x] Read the delays from \`checks.toml\`
- [ ] Show retries on the dashboard

${fence(
  "ts",
  `const delays = check.retry ?? [2_000, 4_000, 8_000];
for (const delay of delays) {
  await sleep(delay);
  if ((await runCheck(check)).ok) return "up";
}
return "down";`,
)}`;

// A ticket's id is its place in the list, so new tickets go at the end.
const rows: readonly [
  title: string,
  status: string,
  milestone: string,
  tag: string,
  assignee: string,
  dependsOn?: readonly number[],
][] = [
  ["HTTP check runner", "Done", "MVP", "checks", "claude"],
  ["TCP and ping checks", "Done", "MVP", "checks", "claude", [1]],
  ["Store check results in SQLite", "Done", "MVP", "storage", "maya"],
  [
    "Retry with backoff before marking a check down",
    "In review",
    "MVP",
    "checks",
    "claude",
    [1, 3],
  ],
  ["Email alerts", "In progress", "MVP", "alerts", "codex", [4]],
  ["Slack webhook alerts", "In progress", "MVP", "alerts", "codex", [4]],
  ["Config file: checks.toml", "Done", "MVP", "config", "maya"],
  ["beacon CLI: add, list, pause", "In progress", "MVP", "cli", "claude", [7]],
  ["Dashboard: uptime per check", "In progress", "MVP", "ui", "maya", [3]],
  ["Public status page", "To do", "Public beta", "ui", "maya", [9]],
  ["Incident timeline", "To do", "Public beta", "ui", "codex", [10]],
  ["Maintenance windows", "To do", "Public beta", "alerts", "claude", [5, 6]],
  ["Teams and on-call rotation", "To do", "Public beta", "alerts", "maya", [12]],
  ["TLS certificate expiry check", "Done", "Public beta", "checks", "claude", [4]],
  ["Install script with systemd unit", "To do", "Public beta", "infra", "claude", [8]],
  ["Docs site: getting started", "To do", "Public beta", "docs", "claude", [15]],
  ["Beta announcement", "To do", "Public beta", "docs", "maya", [13, 16]],
  ["Load test: 5,000 checks a minute", "Done", "Public beta", "perf", "codex", [4]],
  ["Prometheus metrics endpoint", "To do", "1.0", "api", "claude"],
  ["REST API for checks", "To do", "1.0", "api", "codex"],
  ["API tokens", "Backlog", "1.0", "api", "codex", [20]],
  ["Import from other monitors", "Backlog", "1.0", "config", "maya"],
  ["Terraform provider", "To do", "1.0", "infra", "maya", [20]],
  ["Flaky DNS check on IPv6 hosts", "In review", "", "bug", "claude"],
];

const TICKETS: readonly SampleTicket[] = rows.map(
  ([title, status, milestone, tag, assignee, dependsOn], index) => ({
    title,
    status,
    tag,
    assignee,
    ...(milestone === "" ? {} : { milestone }),
    ...(dependsOn === undefined ? {} : { dependsOn }),
    ...(index === 3 ? { description: RETRY } : {}),
  }),
);

const OVERVIEW = `# beacon

A self-hosted uptime monitor: HTTP, TCP and TLS checks, alerts by email and Slack, and a public status page.

::: callout tone=tip Working with agents
claude and codex pick up tickets through the hacopa CLI. Check **In review** each morning.
:::

## MVP

::progress milestone=MVP

## Public beta

::progress milestone="Public beta"

::: columns
::: column
**In flight**

::ticket-list category=started
:::
::: column
**Next up**

::ticket-list status="To do" limit=6
:::
:::

## Start here

- [[guides/Getting started|Getting started]]
- [[architecture/Check runner|Check runner]]
`;

const CHECK_RUNNER = `# Check runner

One loop schedules every check. Each run produces a result row, and three failures in a row open an incident.

| Stage | Owner | Ticket |
| --- | --- | --- |
| Schedule | runner | [[#1]] |
| Retry | runner | [[#4]] |
| Store | storage | [[#3]] |
| Alert | alerts | [[#5]] |

## Scheduling

Checks sit in a timer wheel keyed by their next run time. The loop wakes for the earliest one, runs every check that is due, and sleeps again.

## Retries

A failed check is retried after 2 s, 4 s and 8 s before it is marked down, so a single dropped packet never pages anyone.
`;

const MVP = `Checks run, results are stored and alerts go out by email and Slack: enough to replace the cron scripts on our own servers.

- **Done when** every check type has run for a week without a missed result
- Out of scope: the status page and incidents, both in the public beta
`;

const PAGES: readonly (readonly [folder: string, name: string, body: string])[] = [
  ["", "Overview", OVERVIEW],
  ["", "Roadmap", "# Roadmap\n\nMVP, then the public beta, then 1.0.\n"],
  ["architecture", "Alerting", "# Alerting\n\nAn incident raises one alert per channel.\n"],
  ["architecture", "Check runner", CHECK_RUNNER],
  ["decisions", "001 SQLite for results", "# SQLite for results\n\nOne file, no server.\n"],
  ["guides", "Getting started", "# Getting started\n\nInstall beacon, then add a check.\n"],
];

interface Thread {
  readonly page: string;
  readonly quote: string;
  readonly comments: readonly (readonly [author: string, body: string])[];
}

const THREADS: readonly Thread[] = [
  {
    page: "architecture/Check runner",
    quote: "three failures in a row open an incident",
    comments: [
      ["maya", "Should this be configurable per check? Some endpoints are flaky by nature."],
      [
        "claude",
        "Yes: [[#4]] now reads `retry` from `checks.toml`. I will update this page once it merges.",
      ],
    ],
  },
  {
    page: "architecture/Check runner",
    quote: "so a single dropped packet never pages anyone",
    comments: [["maya", "Worth saying in the status page copy too."]],
  },
  {
    page: "guides/Getting started",
    quote: "add a check",
    comments: [["maya", "Show the command."]],
  },
  {
    page: "Overview",
    quote: "Check In review each morning",
    comments: [["claude", "Two are waiting today."]],
  },
];

const TICKET_COMMENTS: readonly (readonly [author: string, body: string])[] = [
  [
    "claude",
    "Backoff is in `src/runner/retry.ts`. Tests cover the 3-failure rule and a check that recovers on the 2nd retry.",
  ],
  ["maya", "Looks good. Can the delays come from `checks.toml` instead of being fixed?"],
  [
    "claude",
    "Done: `retry = [2, 4, 8]` per check, with those as the default. Ready for another look.",
  ],
];

export interface SampleProjectOptions {
  readonly skipThread1Reply?: boolean;
}

/** Creates the project `beacon` in the folder: statuses, milestones, tickets, a plan and the pages. */
export function makeSampleProject(
  cwd: string,
  home: string,
  options: SampleProjectOptions = {},
): void {
  const run = (args: readonly string[], stdin?: string) => hacopa(cwd, home, args, stdin);
  run(["init", "--name", "beacon"]);
  run(["status", "add", "In review", "--category", "started"]);
  run(["status", "move", "In review", "--before", "Done"]);
  run(["milestone", "create", "MVP", "--date", "2027-01-29", "--description", "-"], MVP);
  run(["milestone", "create", "Public beta", "--date", "2027-03-31"]);
  run(["milestone", "create", "1.0"]);
  for (const ticket of TICKETS) {
    const args = ["ticket", "create", "--title", ticket.title, "--assignee", ticket.assignee];
    args.push("--tag", ticket.tag);
    if (ticket.tag === "bug") args.push("--tag", "checks");
    if (ticket.milestone !== undefined) args.push("--milestone", ticket.milestone);
    if (ticket.dependsOn !== undefined) args.push("--depends-on", ticket.dependsOn.join(","));
    if (ticket.description !== undefined) args.push("--description", "-");
    run(args, ticket.description);
  }
  TICKETS.forEach((ticket, index) => {
    run(["ticket", "update", String(index + 1), "--status", ticket.status]);
  });
  const lanes = ["--lanes", "assignee"];
  run(["plan", "create", "Beta launch", "--filter", 'milestone = "Public beta"', ...lanes]);
  for (const folder of new Set(PAGES.flatMap(([folder]) => (folder === "" ? [] : [folder])))) {
    run(["page-folder", "create", folder]);
  }
  for (const [folder, name, body] of PAGES) {
    const args = ["page", "create", name, "--body", "-"];
    if (folder !== "") args.push("--folder", folder);
    run(args, body);
  }
  for (const [threadIndex, thread] of THREADS.entries()) {
    const [first, ...replies] = thread.comments;
    if (first === undefined) continue;
    const created = run(
      [
        "page-comment",
        "create",
        thread.page,
        "--quote",
        thread.quote,
        "--author",
        first[0],
        "--body",
        "-",
      ],
      first[1],
    );
    const { id } = JSON.parse(created) as { id: number };
    if (threadIndex === 0 && options.skipThread1Reply) continue;
    for (const [author, body] of replies) {
      run(["page-comment", "reply", String(id), "--author", author, "--body", "-"], body);
    }
  }
  for (const [author, body] of TICKET_COMMENTS) {
    run(["ticket", "comment", "add", "4", "--author", author, "--body", "-"], body);
  }
  run(
    ["ticket", "comment", "add", "12", "--author", "claude", "--inbox", "--body", "-"],
    "Should a maintenance window pause the checks, or only the alerts?",
  );
  run(
    ["ticket", "comment", "add", "24", "--author", "claude", "--inbox", "--body", "-"],
    "Found it: the resolver falls back to IPv4 after 5 s, past the check's timeout. Fix is up for review.",
  );
  run(
    [
      "page-comment",
      "create",
      "decisions/001 SQLite for results",
      "--quote",
      "One file, no server.",
      "--author",
      "codex",
      "--inbox",
      "--body",
      "-",
    ],
    "At 5,000 checks a minute the load test kept writes under 2 ms. Can we close this decision?",
  );
}
