---
title: hacopa
description: "A terminal project tracker for one developer and the coding agents working next to them."
template: splash
hero:
  tagline: '<span class="hacopa-human">Human</span><span class="hacopa-bridge">&lt;&gt;</span><span class="hacopa-agent">Agent</span> Control Panel. A place for you and your agents to organise your work.'
  image:
    file: ../../../../assets/readme/hero.png
    alt: "An agent works through the CLI in the bottom pane; the TUI above shows its changes"
  actions:
    - text: Install
      link: getting-started/install/
      icon: right-arrow
    - text: CLI reference
      link: cli/
      variant: minimal
---

hacopa is a terminal app built for one developer and the coding agents working next to them. Agents drive it through a CLI; you read, plan and steer in a TUI.

Everything stays on your machine, in `~/.hacopa`. There is no account, no server and no network access, and nothing is written to your repository.

:::caution[Pre-release]
hacopa is not released yet. Commands and screens may still change.
:::

## Why

You plan your work by talking to an agent, and the agent writes the plan down, usually as markdown files spread across the repository that are hard to navigate and easy to lose. hacopa puts a familiar project tracker next to your agent instead: tickets, a wiki of pages, milestones, and plans drawn as dependency graphs. Agents write to it through the CLI. You get one place to see the whole scope of the project, what the agent is doing, what it plans next and what blocks it.

- **One record for both.** Use hacopa by hand, or let your agents do the data entry while you review and steer. What an agent can do through the CLI, you can see and do in the TUI.
- **Oversee the work, not the agents.** hacopa does not run or schedule agents; it keeps the tickets, pages and plans where you can judge them.
- **Comment where it matters.** Start a thread on the exact sentence of a plan you disagree with. The agent reads the thread and replies through the CLI.
- **The repository stays clean.** No tracker folder, no markdown files to commit, no merge conflicts in ticket files. A git worktree opens its main checkout's project, so agents in worktrees all land in one place.
- **Private by default.** One SQLite database per project, on your disk. Backing up a project is copying its folder.
