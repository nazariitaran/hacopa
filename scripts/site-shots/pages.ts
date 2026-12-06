// The pages the screenshots show. The site's pages quote these bodies next to their pictures.
import type { SamplePage } from "./project.ts";

const fence = (lang: string, body: string) => `\`\`\`${lang}\n${body}\n\`\`\`\n`;

export const PAGES = {
  overview: {
    name: "Overview",
    body: `# beacon

A self-hosted uptime monitor: HTTP, TCP and TLS checks, alerts by email and Slack, and a public status page.

::: callout tone=tip Working with agents
claude and codex pick up tickets through the hacopa CLI. Check **In review** each morning.
:::

## MVP

::progress milestone=MVP

::: columns
::: column
**In flight**

::ticket-list category=started
:::
::: column
**Next up**

::ticket-list status="To do"
:::
:::

## Start here

- [[guides/Getting started]]
- [[architecture/Check runner]]
`,
  },
  gettingStarted: {
    name: "Getting started",
    folder: "guides",
    body: "# Getting started\n\nInstall beacon, then add a check.\n",
  },
  checkRunner: {
    name: "Check runner",
    folder: "architecture",
    body: "# Check runner\n\nThe runner wakes every second and runs the checks that are due.\n",
  },
  alerting: {
    name: "Alerting",
    folder: "architecture",
    body: "# Alerting\n\nA check that stays down past its retries raises an alert.\n",
  },
  markdown: {
    name: "Release notes",
    folder: "examples",
    body: `# Release notes

Beacon **0.4** adds *TLS expiry* checks, drops ~~ping-only~~ hosts and ships \`beacon check --once\`. See the [changelog](https://example.com/changelog).

## What changed

- TLS checks warn 14 days before a certificate expires
- Retries back off: 5 s, 30 s, then 2 min
  1. set \`retries\` on the check
  2. reload the runner

> Results older than 90 days are pruned on start.

| Check | Interval | Timeout |
| :--- | ---: | :---: |
| HTTP | 30 s | 10 s |
| TLS | 1 h | 10 s |

### Before the release

- [x] Write the migration
- [x] Update the install script
- [ ] Run the soak test
`,
  },
  links: {
    name: "Links",
    folder: "examples",
    body: `The runner is in [[architecture/Check runner]], and alerts in [[architecture/Alerting|how alerts fire]].

Next up: [[#9]], then [[#10|the timeline]]. A bare #12 stays text.

A link to a page that is not there: [[Install guide]].
`,
  },
  callouts: {
    name: "Callouts",
    folder: "examples",
    body: `::: callout Checks run from one host
A host that goes down looks like every check failing.
:::

::: callout tone=tip Working with agents
claude and codex pick up tickets through the hacopa CLI.
:::

::: callout tone=warning Freeze
Only release blockers land after Friday.
:::

::: callout tone=danger Data loss
\`beacon reset\` deletes every result.
:::
`,
  },
  tabs: {
    name: "Tabs",
    folder: "examples",
    body: `::: tabs
::: tab Linux
Install the systemd unit:

${fence("sh", "sudo beacon install --systemd")}:::
::: tab macOS
Install the launchd agent:

${fence("sh", "beacon install --launchd")}:::
::: tab Docker
${fence("sh", "docker run -d -v beacon:/data beacon/beacon")}:::
:::
`,
  },
  details: {
    name: "Details",
    folder: "examples",
    body: `::: details Why SQLite
One file, no server, and a write lock that suits one runner.
:::

::: details How results are pruned open=yes
On start, the runner deletes results older than \`retentionDays\`.
:::
`,
  },
  columns: {
    name: "Columns",
    folder: "examples",
    body: `::: columns
::: column
**Checks**

- HTTP and HTTPS
- TCP ports
- TLS expiry
:::
::: column
**Alerts**

- Email
- Slack webhooks
:::
:::
`,
  },
  ticketList: {
    name: "Ticket list",
    folder: "examples",
    body: "::ticket-list milestone=MVP\n",
  },
  ticketTable: {
    name: "Ticket table",
    folder: "examples",
    body: '::ticket-table milestone="Public beta" columns=id,title,status,assignee sort=status\n',
  },
  progress: {
    name: "Progress",
    folder: "examples",
    body: "**MVP**\n\n::progress milestone=MVP\n\n**Alerts**\n\n::progress tag=alerts\n",
  },
  plan: {
    name: "Plan",
    folder: "examples",
    body: '::plan name="Beta launch"\n',
  },
  code: {
    name: "Code",
    folder: "examples",
    body: `${fence(
      "ts",
      `export async function runCheck(check: Check): Promise<Result> {
  const started = performance.now();
  // A check that times out counts as down.
  const response = await probe(check.url, check.timeoutMs);
  return { ok: response.ok, ms: performance.now() - started };
}`,
    )}
${fence(
  "diff",
  `@@ -12,3 +12,4 @@ retries: 3
-backoff: fixed
+backoff: exponential
+maxDelay: 2m`,
)}`,
  },
  flowchart: {
    name: "Flowchart",
    folder: "examples",
    body: fence(
      "mermaid",
      `flowchart LR
  Runner[Check runner] --> Results[(Results)]
  Runner -->|down| Alert{Alert?}
  Alert -->|email| Email([Email])
  Alert -->|webhook| Slack([Slack])`,
    ),
  },
  sequence: {
    name: "Sequence",
    folder: "examples",
    body: fence(
      "mermaid",
      `sequenceDiagram
  participant R as Runner
  participant H as Host
  participant A as Alerts
  R->>H: GET /health
  H-->>R: 503
  loop backoff
    R->>H: retry
  end
  R->>A: check down
  Note over A: email and Slack`,
    ),
  },
  state: {
    name: "State",
    folder: "examples",
    body: fence(
      "mermaid",
      `stateDiagram-v2
  [*] --> Up
  Up --> Retrying: check fails
  Retrying --> Up: check passes
  Retrying --> Down: retries spent
  Down --> Up: check passes`,
    ),
  },
  er: {
    name: "Entities",
    folder: "examples",
    body: fence(
      "mermaid",
      `erDiagram
  HOST ||--o{ CHECK : has
  CHECK ||--o{ RESULT : records
  CHECK {
    int id PK
    int host_id FK
    string url
  }
  RESULT {
    int check_id FK
    bool ok
    int ms
  }`,
    ),
  },
  c4: {
    name: "Context",
    folder: "examples",
    body: fence(
      "mermaid",
      `C4Context
  title Beacon
  Person(admin, "Admin", "Sets up checks")
  System(beacon, "Beacon", "Runs checks, sends alerts")
  System_Ext(slack, "Slack", "Shows alerts")
  Rel(admin, beacon, "Configures")
  Rel(beacon, slack, "Posts to")`,
    ),
  },
  mindmap: {
    name: "Roadmap",
    folder: "examples",
    body: fence(
      "mermaid",
      `mindmap
  root((Beacon))
    Checks
      HTTP
      TCP
      cert))Cert expiry((
    Alerts
      Email
      Slack
      hooks{{Webhooks}}
    hosts[Hosts]
      EU
      US
    ideas)Ideas(
      Status page
      Maintenance windows`,
    ),
  },
  problems: {
    name: "Problems",
    folder: "examples",
    body: `See [[Install guide]].

::ticket-list status=Blocked

::: callout tone=loud
Freeze on Friday.
:::
`,
  },
} satisfies Record<string, SamplePage>;
