---
title: Tickets and statuses
description: "How tickets, status categories, tags, assignees, dependencies, and safe edits work in hacopa."
---

A ticket tracks a single unit of work — a feature, bug, refactor, or investigation — with a title, markdown description, status, tags, assignee, milestone, and dependencies on other tickets.

In the TUI, the Tickets page (`shift+t`) gives you three views that you cycle through with `[` and `]`: **Board** shows columns by status, **Table** lets you filter (`/`) and sort (`o` and `shift+o`) across fields, and **Backlog** lists tickets in manual priority order where you can reorder them with `shift+up` and `shift+down`. New tickets start at the bottom of their status. Across all three views, press `n` to create a ticket, `e` to edit the selected one, `s` to change its status, `enter` to open its detail view and comments, and `delete` or `backspace` to delete it.

![The ticket board](../../../../../assets/readme/board.png)

## Statuses and categories

Every status belongs to one of four fixed categories: `backlog`, `unstarted`, `started`, and `complete`. A new project starts with these four statuses:

| Status | Category | Role |
| --- | --- | --- |
| Backlog | `backlog` | Fixed; cannot be renamed or removed, and is always the only status in `backlog` |
| To do | `unstarted` | Default starting status for new tickets |
| In progress | `started` | Active work |
| Done | `complete` | Finished work |

Categories give your custom workflow consistent meaning across the rest of hacopa. Anything in a `complete`-category status counts as finished for [milestone](../milestones/) progress, [plan](../plans/) readiness (unblocking dependent tickets), and the `hideDoneAfterDays` project setting that hides older completed tickets from the board. Filters and live doc blocks can match a category instead of a specific status name, so they keep working if you add or rename statuses later.

You can add, rename, reorder, remove, and choose the starting status directly in **TUI Settings (`,`) → Statuses**, or from the CLI with [`hacopa status`](../../cli/status/). Removing a status moves its tickets to Backlog, or to another status you pick.

## Tags and assignees

Tags are lightweight labels that you add and remove directly on a ticket's form in the TUI. There is no separate tag catalog to maintain — a tag exists as long as at least one ticket uses it. When you need to rename or delete a tag across the whole project at once, use [`hacopa tag`](../../cli/tag/).

Assignees are plain text names — yours, a teammate's, or an agent's — with no accounts or user list to configure.

## Dependencies

A ticket can list other tickets it depends on. hacopa validates the graph so a ticket cannot depend on itself or a nonexistent ticket, and any circular dependency is rejected with the shortest cycle shown.

Dependencies do not lock status changes — you can still move a blocked ticket forward whenever you need to — and they drive [plan graphs](../plans/) and card readiness. Opening a ticket's detail screen shows both what it depends on and what it blocks, so you can jump straight to any linked ticket with `enter`.

## Comments, safe edits, and export

Every ticket includes a flat comment list at the bottom of its detail screen where you and your agents leave implementation notes or review questions (see [Comments and Inbox](../comments/)).

Any edit to a ticket's fields gives it a new etag (reordering tickets does not). In the TUI, if someone — or an agent — updates a ticket while you have its edit form open, a conflict dialog lets you reload the fresh version or overwrite it. In the CLI, agents pass `--if-match <etag>` on updates so they never silently overwrite your changes (see [working with agents](../../getting-started/working-with-agents/)).

Tickets are deleted rather than archived. Deleting a ticket automatically removes it from any other ticket's dependency list.

To share a ticket outside hacopa, export it as standard markdown — including its metadata, description, and comments — with `hacopa ticket export <ref> [--output <path>]` (see [`hacopa ticket`](../../cli/ticket/)).

![A ticket's detail with a description, dependencies and comments](../../../../../assets/readme/ticket.png)
