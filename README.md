<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/hacopa-mark.svg">
  <img src="assets/brand/hacopa-mark-light.svg" alt="" width="96">
</picture>

# hacopa

Human<>Agent Control Panel — a terminal workspace for you and your coding agents.

Stay organized with your work without leaving the terminal.

Agents update tickets, docs, and plans through a structured CLI while you read, review, and steer in a keyboard-first TUI. Everything stays local: no account, no server, and nothing added to your repository.

```sh
brew install nazariitaran/tap/hacopa
```

On macOS and Linux, arm64 and x64; see [Install & quick start](#install--quick-start) for the details.

![Layered hacopa TUI windows (ticket board, docs with anchored comments, and a dependency plan) each paired with an agent CLI session below](assets/readme/hero.png)

<sub>Ticket board, docs with inline review comments, and a dependency plan — each showing the TUI refreshed above a real coding agent CLI session.</sub>

> **Pre-release:** hacopa is under active development; commands and screens may still change before 1.0.

## Why hacopa

Software engineering moved into the terminal with Claude Code, Codex, Cursor, GitHub Copilot, OpenCode, and others. Planning did not. Plans either end up as scattered markdown files checked into the repository or push you out to a heavy web tracker built for teams rather than solo work.

hacopa puts a real project tracker right beside your agent: tickets, living docs, milestones, and dependency plans in one local workspace. Agents handle the structured updates while you keep a clear view of scope, progress, and every document your agent produces (if you want) without leaving the terminal.

- **One shared record.** Work in the TUI by hand or let agents handle the bookkeeping through the CLI. Both read and write the same project state.
- **Oversee the work, not the agents.** hacopa is not an agent orchestrator. It does not spawn or schedule runtimes. It gives you one place to inspect and steer what they are building.
- **Review inline on the exact sentence.** Disagree with part of an agent's spec? Anchor a comment thread directly to that quote. The agent reads the thread and replies in place.
- **Clean repositories and git worktrees.** No `.tracker/` folder to commit and no merge conflicts in ticket files. Git worktrees resolve to the main checkout's project automatically, so parallel agents work in the same hacopa project.
- **Local and private by default.** One SQLite database per project on your disk, no network calls but a daily update check you can turn off, and backups are just copying a folder.

## What's inside

### Tickets

Organize work across Board, Table, and Backlog views with custom statuses grouped into four workflow stages (backlog, unstarted, started, complete). Tickets support tags, assignees, milestones, dependencies, markdown descriptions, and comments.

![The ticket board](assets/readme/board.png)

Open any ticket to read its full description, inspect what it depends on and what it blocks, and follow the conversation between you and your agents.

![A ticket's detail with a description, dependencies and comments](assets/readme/ticket.png)

### Milestones & dependency plans

Group releases into ordered milestones with target dates and live progress tracking.

![A milestone with its tickets and description](assets/readme/milestone.png)

Save any slice of tickets as a plan to view execution order as an interactive left-to-right dependency graph with optional assignee lanes. Select a ticket to trace its upstream prerequisites and everything it unblocks, with each card showing whether it is done, in progress, ready, or blocked.

![A plan with lanes per assignee and one ticket traced](assets/readme/plan.png)

### Docs

Keep architecture notes, specs, and runbooks in a folder tree of markdown pages with wiki links to other pages and tickets, syntax-highlighted code blocks, Mermaid diagrams (flowchart, state, sequence, ER, C4, and mind map), and layout blocks for tabs, callouts, collapsible details, and columns. Live blocks pull real ticket lists, tables, progress bars, and plans straight into a page so documentation stays current as work moves.

Edit pages directly in the built-in TUI editor, archive finished folders, export standard markdown, and validate pages for broken links or blocks.

![A docs page with progress bars and live ticket lists](assets/readme/docs.png)

### Inline review & Inbox

Attach comment threads to specific quotes in any page; anchors stay linked even as surrounding text changes. When an agent hits a decision or needs sign-off, it flags the comment into your Inbox so open questions surface in one place instead of getting buried in terminal scrollback.

![A page with a comment thread open beside it](assets/readme/comments.png)

## Built for coding agents

Agents drive hacopa through a predictable CLI, with no MCP server required. Every command supports structured `--json` output, bodies over stdin, stable exit and error codes, etag conflict protection, and full-text search across tickets, pages, and comments.

hacopa ships a built-in skill that teaches agents how to use it. On first launch, the TUI detects installed coding agents (Claude Code, Codex, Cursor, Gemini, GitHub Copilot, OpenCode, Pi, Devin, and Kiro) and offers to install the skill for them, or you can run `hacopa skill install` anytime. Because the installed stub reads its instructions straight from the hacopa binary, it never goes stale across upgrades.

## Install & quick start

On macOS 13 or later, or Linux with glibc 2.39 or later (arm64 or x64), install with [Homebrew](https://brew.sh):

```sh
brew install nazariitaran/tap/hacopa
```

Upgrade with `brew upgrade hacopa`; `brew uninstall hacopa` removes it and leaves your data. Every release archive and binary carries a GitHub build attestation; the [install guide](https://nazariitaran.github.io/hacopa/getting-started/install/) shows how to verify one.

Run `hacopa` inside any repository to create a project for that folder and open the TUI (or run `hacopa init --name my-app` first to choose a custom name). Run `hacopa help` for the full CLI surface.

A few keys to orient yourself in the TUI:

- `?` — shortcuts available on the current screen
- `ctrl+k` — command palette to jump to any command, ticket, page, milestone, or plan
- `ctrl+r` — refresh to pull in changes made by an agent (the TUI never polls or watches files)
- `,` — Settings, including 22 contrast-checked themes, keybindings, coding-agent skills, and [Nerd Font](https://www.nerdfonts.com) (default) or plain Unicode icons

## Technical notes & development

### Local data & security

- **Per-project SQLite:** stored under `~/.hacopa` (override with `HACOPA_HOME`), alongside user settings, the project registry, and 14-day diagnostic logs.
- **Offline by design:** the only network request is the TUI's update check, at most once a day, which asks GitHub for the latest release version and sends nothing about you or your projects. Turn it off with `hacopa settings set updateCheck false` or `HACOPA_NO_UPDATE_CHECK=1`. hacopa runs no background daemon.
- **Safe rendering:** terminal escape sequences are stripped from stored content before rendering, and pages never execute code.
- **Locked supply chain:** every dependency is pinned to an exact version with no install scripts.

### Development

Requires [Bun](https://bun.sh) 1.4.4 and `git`.

```sh
git clone https://github.com/nazariitaran/hacopa.git
cd hacopa
bun install --frozen-lockfile
bun src/main.ts          # run from source
bun link                 # put `hacopa` in ~/.bun/bin, running from this checkout
bun run check            # pins, lint, typecheck, tests, speed budgets
```

See [`AGENTS.md`](AGENTS.md) for architecture rules and invariants, [`docs/`](docs/) for subsystem notes, and [`site/`](site/) for the documentation site source.

## Licence

[MIT](LICENSE)
