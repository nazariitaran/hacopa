<picture>
  <source media="(prefers-color-scheme: dark)" srcset="assets/brand/hacopa-mark.svg">
  <img src="assets/brand/hacopa-mark-light.svg" alt="" width="96">
</picture>

# hacopa

Human<>Agent Control Panel. A place for you and your agents to organise your work.

A terminal app built for one developer and the coding agents working next to them. Agents drive it through a CLI; you read, plan and steer in a TUI.

Everything stays on your machine, in `~/.hacopa`. There is no account, no server and no network access, and nothing is written to your repository.

![An agent works through the CLI in the bottom pane; the TUI above shows its changes](assets/readme/hero.png)

<sub>Bottom: an agent finishes #8, asks the plan which ticket is ready, and starts #15. Top: after `ctrl+r`, the TUI marks what changed with a dot.</sub>

> **Status: pre-release.** Things may change before the first release.

## Why

Software engineering has moved into the terminal: Claude Code, Copilot CLI, opencode and the rest. You plan your work by talking to an agent, and the agent writes the plan down, usually as markdown files spread across the repository that are hard to navigate and easy to lose. Teams keep this kind of work in Jira or Linear, but a solo developer working with agents rarely wants to leave the terminal for it.

hacopa puts a familiar project tracker next to your agent: tickets, a wiki of pages, milestones, and plans drawn as dependency graphs. Agents write to it through the CLI. You get one place to see the whole scope of the project, what the agent is doing, what it plans next and what blocks it.

- **One record for both.** Use hacopa by hand, or let your agents do all the data entry while you review and steer. What an agent can do through the CLI, you can see and do in the TUI.
- **Oversee the work, not the agents.** hacopa is not an agent orchestrator. It doesn't run or schedule agents; it keeps the tickets, pages and plans where you can judge them.
- **Comment where it matters.** Reviewing an agent's plan? Start a thread on the exact sentence you disagree with. The agent reads the thread and replies through the CLI.
- **The repository stays clean.** No `.tracker/` folder, no markdown files to commit, no merge conflicts in ticket files. A git worktree opens its main checkout's project, so agents in worktrees all land in one place.
- **Private by default.** One SQLite database per project, on your disk. No account, no server. Backing up a project is copying its folder.

## What's in it

### Tickets

Statuses grouped into four categories (backlog, unstarted, started, complete), tags, an assignee, a milestone, dependencies, and a manual order. Board, table and backlog views, a detail screen and a form.

![The ticket board](assets/readme/board.png)

A ticket's description is markdown. The detail shows what it depends on, what it blocks, and its comments, where people and agents talk.

![A ticket's detail with a description, dependencies and comments](assets/readme/ticket.png)

### Docs

A folder tree of markdown pages (CommonMark plus GFM tables, task lists and strikethrough), `[[wiki links]]` to pages and tickets, highlighted code blocks, Mermaid diagrams (flowchart, state, sequence, ER, C4 and mind map), `:::` blocks for tabs, callouts, details and columns, and `::` blocks for live ticket lists and tables, progress bars and plans. `hacopa page check` finds broken links and blocks, so an agent can check what it wrote.

Pages and folders you are done with can be archived, and `page export` and `ticket export` write a page or a ticket out as standard markdown.

![A docs page with progress bars and live ticket lists](assets/readme/docs.png)

### Comments

Threads anchored to a quote in a page. They follow the text when the page is edited. Tickets have plain comment lists. An agent flags a comment with `--inbox` when it needs you, and the Inbox shows those comments, the unread ones by default.

![A page with a comment thread open beside it](assets/readme/comments.png)

### Search

`hacopa search` finds every line in tickets, pages and comments that mentions any of your words, in one call, with the headings above each hit. It caps what it shows, says what it left out and how to read on, and `page show` and `ticket show` take `--lines` to read just the part around a hit.

### Milestones and plans

A milestone is a named, ordered package of tickets with an optional date and progress.

![A milestone with its tickets and description](assets/readme/milestone.png)

A plan is a saved set of tickets drawn as a dependency graph, left to right, with optional lanes per assignee. Select a ticket to trace what it needs and what it unblocks. Each card shows whether it is done, in progress, ready or blocked, and `hacopa plan trace --json` gives an agent what a ticket needs and unblocks.

![A plan with lanes per assignee and one ticket traced](assets/readme/plan.png)

## Install

You need [Bun](https://bun.sh) 1.4.4 and git.

```sh
git clone https://github.com/nazariitaran/hacopa.git
cd hacopa
bun install --frozen-lockfile
bun link
```

`bun link` puts `hacopa` in `~/.bun/bin`, running from the checkout. Make sure that folder is on your `PATH`.

## Quick start

In the repository you want to track:

```sh
hacopa init --name my-app
hacopa ticket create --title "Parse flags" --tag cli
hacopa ticket create --title "Write help" --depends-on 1
hacopa ticket update 1 --status "In progress"
hacopa ticket list
```

```text
1  In progress  Parse flags  [cli]
2  To do        Write help
```

Run `hacopa` with no command to open the TUI; in a folder with no project it creates one named after the folder. Run `hacopa help` for every command, and `hacopa help <command>` for its flags; `hacopa version` prints the version.

## The TUI

The TUI has five pages: Docs, Tickets, Milestones, Plans and Inbox. It opens on Docs. A few keys to start with:

| Key | Action |
| --- | --- |
| `?` | help: every key that works on the current screen |
| `ctrl+k` (`cmd+k`) | command palette; type to find a command, ticket, page, milestone or plan |
| `shift+d` `shift+t` `shift+m` `shift+p` `shift+i` | go to Docs, Tickets, Milestones, Plans, Inbox |
| `/` | filter the list on screen |
| `ctrl+r` (`cmd+r`) | refresh, to see what an agent changed |
| `escape` | back |
| `q` | quit |

The mouse works too. Every action is a named command, and you can rebind any of them in `~/.hacopa/settings.json`.

The TUI never refreshes on its own: no polling, no timers, no file watching. Press `ctrl+r` when you want to see outside changes.

## Using hacopa with a coding agent

The CLI is a contract for agents:

- `--json` on every command prints one JSON document on stdout.
- Exit codes are stable: 0 success, 1 error, 2 usage. An error prints `{"error": {"code", "message", "details"}}` on stderr, and `code` is one of a fixed set.
- Bodies come from stdin: `--description -`, `--body -`.
- Every ticket, page, milestone and plan has an etag. Pass it back with `--if-match`, and a write fails with `conflict` instead of overwriting a change the agent has not seen.

```sh
etag=$(hacopa ticket show 1 --json | jq -r .etag)
hacopa ticket update 1 --status Done --if-match "$etag" --json
```

hacopa ships a skill that teaches an agent the whole CLI. The first time the TUI opens, it offers to install the skill for the coding agents it finds, such as Claude Code, Codex, Cursor, Gemini CLI, GitHub Copilot, OpenCode and Pi. Settings, under Coding agents, changes that later, and so does the CLI:

```sh
hacopa skill install
```

The installed skill is a short stub that tells the agent to run `hacopa skill show`, which prints the instructions from the binary, with topics such as `hacopa skill show plans` for the rest. So the skill always matches the hacopa you have, and an upgrade needs no reinstall. Every example in it runs as a test ([`src/core/skill/`](src/core/skill/)), so it stays in step with the CLI.

After an agent creates or changes something, it can hand you a line such as `hacopa ticket open 12 --project my-app`, which opens the TUI on that ticket.

## Where your data lives

- `~/.hacopa/projects/<id>/project.db`: one SQLite database per project.
- `~/.hacopa/registry.json`: which folders open which project.
- `~/.hacopa/settings.json`: your settings.
- `~/.hacopa/logs/`: a diagnostic log, one file per day, kept 14 days. It never holds ticket, page or comment content. `hacopa logs` prints it.

Set `HACOPA_HOME` to use another folder. A project is found from the working directory (or the root of a git worktree of it); `--project <name>` works from anywhere. `hacopa init --link <name>` attaches another folder to an existing project.

## Settings and themes

```sh
hacopa settings list
hacopa settings set theme catppuccin-mocha --scope user
hacopa settings set startupPage board
```

Themes: `catppuccin-frappe`, `catppuccin-latte`, `catppuccin-macchiato`, `catppuccin-mocha`, `dark`, `dracula`, `github-dark`, `github-light`, `gruvbox-dark`, `gruvbox-light`, `hacopa` (default), `high-contrast-dark`, `high-contrast-light`, `light`, `monokai`, `nord`, `rose-pine`, `rose-pine-dawn`, `solarized-dark`, `solarized-light`, `tokyo-night` and `tokyo-night-day`. Every theme passes WCAG contrast checks in the tests. A project can set its own theme over yours.

Icons come from a [Nerd Font](https://www.nerdfonts.com) by default, as in the screenshots above. If your terminal has none, `hacopa settings set icons unicode --scope user` switches to plain Unicode icons, which need no special font.

## Security

- Terminal escape sequences are stripped from stored content before it is drawn.
- Pages never run code.
- hacopa opens no network connection.
- Every dependency is pinned to an exact version, and none runs an install script.

## Development

```sh
bun install --frozen-lockfile
bun src/main.ts          # run from the checkout
bun run check            # pins, lint, type check, tests, speed budgets
```

[`AGENTS.md`](AGENTS.md) has the layer rules and invariants, and [`docs/`](docs) the mechanics of each area. hacopa tracks its own build in hacopa.

## Licence

[MIT](LICENSE)
