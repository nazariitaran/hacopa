---
title: Projects and folders
description: "How hacopa organizes work into local projects and connects them to your folders and git worktrees."
---

hacopa organizes work into self-contained local projects, each stored in its own SQLite database under `~/.hacopa/projects/<id>/` (or `$HACOPA_HOME/projects/<id>/` if you set `HACOPA_HOME`). Nothing is written into your repository, so your git status stays clean and you never have to commit or ignore tracker files.

## What lives in a project

Every project keeps its own statuses, tags, and project settings alongside five connected tools:

- [Docs](../pages/) for specs, architecture notes, checklists, and diagrams.
- [Comments and Inbox](../comments/) for inline review threads on pages, ticket discussions, and questions an agent flags for you.
- [Tickets](../tickets/) for tasks, bugs, and their dependencies.
- [Milestones](../milestones/) for ordered releases and deliverables.
- [Plans](../plans/) for visual dependency graphs across any slice of tickets.

## How hacopa finds your project

Whenever you run `hacopa`, it resolves the project in this order:

1. `--project <name>`, matched case-insensitively. This works from any directory.
2. An exact match on your current working directory in `~/.hacopa/registry.json`.
3. If your working directory is the root of a linked git worktree, the project registered to its main checkout.

Subdirectories do not walk up to a parent folder's project. Run hacopa from the registered folder itself (or a worktree root), or pass `--project <name>` from anywhere else. If a CLI command finds no matching project, it exits with `no-project` and lists the projects you have.

## Creating and managing projects

Opening the TUI with `hacopa` in an unregistered folder creates a project automatically and registers that directory. The project takes the folder's name; if another project already uses that name, hacopa adds a short random suffix such as `my-app-kqz`.

To pick a name up front from the command line, run `hacopa init --name <name>` (see [`hacopa init`](../../cli/init/)). Running `hacopa init` at the root of a linked git worktree registers the main checkout instead, so every worktree — and every coding agent working in one — opens the same project.

To connect another directory to an existing project, run `hacopa init --link <project>` from that directory. Use [`hacopa project list`](../../cli/project/) to see all your projects, their IDs, and the folders registered to each one.

To rename a project later, edit its name in TUI Settings (`,`) or run `hacopa settings set name <new-name> --scope project` (see [`hacopa settings`](../../cli/settings/)).
