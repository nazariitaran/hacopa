---
title: Touring the TUI
description: "Walk through Docs, Tickets, Milestones, Plans, Inbox, Settings, filtering, and refreshing."
sidebar:
  order: 3
---

Run `hacopa` with no subcommand (or `hacopa --project <name>`) to open the TUI. In a folder with no registered project, hacopa creates one named after the folder first. Throughout this guide, `ctrl+` shortcuts always work across all terminals.

The TUI is organized into five top-level screens, each one shortcut away, plus Settings on `,`:

| Screen | Key | What you do there |
| --- | --- | --- |
| Docs | `shift+d` | Browse folders, read and edit markdown pages, tick tasks, and comment on text |
| Tickets | `shift+t` | Track tickets across Board, Table, and Backlog views, edit fields, and comment |
| Milestones | `shift+m` | Order release packages, track completion progress, and inspect their tickets |
| Plans | `shift+p` | Explore interactive dependency graphs, trace blockers, and inspect readiness |
| Inbox | `shift+i` | Review comments and questions agents flagged for your attention |
| Settings | `,` | Configure project settings, ticket statuses, themes, icons, keys, and agent skills |

The project setting `startupPage` (`docs` by default, or `board`) chooses which screen opens when you launch hacopa.

## Docs

Press `shift+d` for your project wiki. The sidebar shows your folder tree beside the rendered markdown page; press `tab` or `enter` to move between the tree and the reader, or press `f` to focus the current page full-screen. Use `[` and `]` to switch between the **Live** and **Archived** views.

![A docs page with progress bars and live ticket lists](../../../../../assets/readme/docs.png)

In the tree, press `n` to create a page, `shift+n` to create a folder, `r` to rename, `m` to move, and `a` / `shift+a` to archive or unarchive. Press `e` on any live page to open the built-in markdown editor and `ctrl+s` (`cmd+s` on macOS) to save. While reading a page (or from the tree when a page is shown beside it), press `ctrl+f` to [find text in the document](../../concepts/pages/#finding-text-in-a-page), tick checkboxes directly with `enter` or a click, or highlight a passage with `v` (or by dragging with the mouse) and press `c` to start an anchored comment thread right beside the text. See [pages and blocks](../../concepts/pages/) for live blocks, wiki links, and diagrams.

## Tickets

Press `shift+t` to manage tickets across three views switched with `[` and `]`: **Board** (one column per non-backlog status), **Table** (press `o` to cycle sort columns and `shift+o` to reverse), and **Backlog** (reorder tickets manually with `shift+up` and `shift+down`).

![The ticket board](../../../../../assets/readme/board.png)

![The ticket table](../../../../../assets/readme/table.png)

From any view, press `n` to create a ticket, `e` to edit the selected ticket, `s` for a quick status change, and `enter` to open its detail screen. Inside ticket detail, press `c` to add a comment (`ctrl+s` / `cmd+s` to post). If you set `hideDoneAfterDays` in project settings, tickets in any `complete`-category status (such as `Done`) that have not changed for longer than that many days are hidden from Tickets views and ticket pickers, though already-selected tickets in pickers and command palette search still include them. See [tickets and statuses](../../concepts/tickets/) for details.

## Milestones

Press `shift+m` to view milestones in your chosen order, each showing its optional date and completion count. Press `n` to create a milestone, `e` to edit one, and `shift+up` / `shift+down` to reorder them.

![The Milestones page](../../../../../assets/readme/milestones.png)

Press `enter` to open a milestone and inspect its tickets alongside its markdown description, or press `p` (from either the list or the milestone screen) to jump straight into an interactive dependency graph of its tickets. See [milestones](../../concepts/milestones/) for more.

![A milestone with its tickets and description](../../../../../assets/readme/milestone.png)

## Plans

Press `shift+p` to open your saved plans (`n` to create one, `e` to edit its filter or lane layout, `enter` to view the graph). Each plan renders its matching tickets left-to-right by dependency depth, optionally grouped into lanes by assignee.

![A plan with lanes per assignee and one ticket traced](../../../../../assets/readme/plan.png)

Inside a plan, use arrow keys to select a card and trace both what it depends on and what it unblocks (`escape` clears the trace). Pan the canvas with `shift+arrows`, zoom cards with `+`, `-`, and `0` (fit to screen), press `d` to toggle the plan description, press `e` to change its filter or toggle assignee lanes, or press `enter` to open the selected ticket. See [plans](../../concepts/plans/) for filter syntax and readiness rules.

## Inbox

Press `shift+i` to check comments that agents flagged with `--inbox` because they need a decision, answer, or review. The Inbox tab in the header displays the unread count, and `[` / `]` switch between **Unread**, **Read**, and **All**.

![The Inbox with three unread comments](../../../../../assets/readme/inbox.png)

Press `enter` on any item to jump straight to its comment thread on the page or ticket, which automatically marks it read. You can also mark items read or unread from the list with `r` and `u`. See [the Inbox](../../concepts/comments/#the-inbox) for how agents use it.

## Settings

Press `,` from any screen to open Settings. The sidebar groups **Project** settings first—project name, startup page, project theme override, starting status for new tickets, hiding old completed tickets, and managing ticket statuses directly—followed by **Global** settings that apply across all projects: appearance (theme and icons), your comment profile name, editing keys with a searchable read-only keybinding reference, and coding agent skill installation. See [settings and themes](../settings-and-themes/) for every option.

![The Appearance section of Settings](../../../../../assets/readme/settings.png)

## Filtering and the command palette

Press `/` on any of the five top-level screens to filter the items currently on screen. Press `escape` once to leave the filter input while keeping the filter active, and `escape` again to clear it.

Press `ctrl+k` anywhere to open the command palette, which searches every TUI command as well as tickets, pages, milestones, and plans across the project. See [keys, palette and rebinding](../keys/) for more.

## Refreshing and unsaved work

The TUI never polls, runs timers, or watches files. When an agent updates your project, press `ctrl+r` to reload; changed items appear with a dot so you can quickly see what is new.

If you try to leave a form, close the page editor, switch screens, or quit while you have unsaved edits, hacopa asks before discarding your work. And if an agent modified the same ticket, page, milestone, or plan while you were editing it, saving warns you of the conflict and lets you overwrite, reload, or keep editing.

## Deep-linking from the terminal

You can launch the TUI straight to a specific ticket, page, milestone, or plan from any shell:

```sh
hacopa ticket open 12
hacopa page open "guides/Install"
hacopa plan open "Launch"
hacopa milestone open "Beta"
```

Pressing `escape` from a deep-linked screen returns you to the project's startup page. Agents can hand you one of these commands (with `--project <name>`) after finishing an update so you can inspect it immediately.
