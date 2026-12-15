---
title: hacopa
description: "A terminal project tracker for one developer and the coding agents working alongside them."
template: splash
hero:
  tagline: '<span class="hacopa-human">Human</span><span class="hacopa-bridge">&lt;&gt;</span><span class="hacopa-agent">Agent</span> Control Panel — a terminal workspace for you and your coding agents.'
  actions:
    - text: Install
      link: getting-started/install/
      icon: right-arrow
    - text: Quickstart
      link: getting-started/first-project/
      variant: minimal
---

Stay organized with your work without leaving the terminal.

Agents update tickets, docs, and plans through a structured CLI while you read, review, and steer in a keyboard-first TUI. Everything stays local: no account, no server, and nothing added to your repository.

```sh
brew install nazariitaran/tap/hacopa
```

On macOS and Linux, arm64 and x64; the [install guide](getting-started/install/) has the requirements, how to verify a download, and other ways to install.

:::caution[Pre-release]
hacopa is under active development; commands and screens may still change before 1.0.
:::

## Why hacopa

Software engineering moved into the terminal with Claude Code, Codex, Cursor, GitHub Copilot, OpenCode, and others. Planning did not. Plans either end up as scattered markdown files checked into the repository or push you out to a heavy web tracker built for teams rather than solo work.

hacopa puts a real project tracker right beside your agent: tickets, living docs, milestones, and dependency plans in one local workspace. Agents handle the structured updates while you keep a clear view of scope, progress, and every document your agent produces (if you want) without leaving the terminal.

- **One shared record.** Work in the TUI by hand or let agents handle the bookkeeping through the CLI. Both read and write the same project state.
- **Oversee the work, not the agents.** hacopa is not an agent orchestrator. It does not spawn or schedule runtimes. It gives you one place to inspect and steer what they are building.
- **Review inline on the exact sentence.** Disagree with part of an agent's spec? Anchor a comment thread directly to that quote. The agent reads the thread and replies in place.
- **Clean repositories and git worktrees.** No `.tracker/` folder to commit and no merge conflicts in ticket files. Git worktrees resolve to the main checkout's project automatically, so parallel agents work in the same hacopa project.
- **Local and private by default.** One SQLite database per project on your disk, no account or server, and backups are just copying a folder.
