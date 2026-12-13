---
title: Projects and folders
description: "How a folder, or a git worktree of it, finds its project."
---

A project holds tickets, statuses, tags, milestones, plans, pages, folders of pages and comments. Each project is one SQLite database in the data folder, `~/.hacopa`; nothing is kept in your repository.

## How a command finds its project

hacopa looks for the project in this order:

1. `--project <name>`, matched ignoring case. It works from any folder.
2. The working directory, matched exactly against the folders registered for a project.
3. When the working directory is the root of a linked git worktree, the project of its main checkout.

A subfolder of a registered folder finds nothing; run hacopa from the folder itself or pass `--project`. A command that finds no project fails with `no-project` and lists the projects there are.

## Registering folders

[`hacopa init`](../../cli/init/) registers the working directory for a new project, or links it to an existing one. Run at the root of a git worktree, it registers the main checkout, so every worktree, and every agent working in one, lands in the same project.

Opening the TUI in a folder with no project creates a project named after the folder, as `hacopa init` with no `--name` does. Where `hacopa init` fails when another project has that name, the TUI adds `-` and three random lowercase letters, as in `my-app-kqz`.
