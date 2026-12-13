---
title: Pages of the TUI
description: "Docs, Tickets, Milestones, Plans and Inbox."
sidebar:
  order: 4
---

Run `hacopa` with no command, or with only `--project <name>`, in a terminal to open the TUI. In a folder with no project, it first creates one named after the folder. It has five pages, each a key away:

| Page | Key | What it shows |
| --- | --- | --- |
| Docs | `shift+d` | the folder tree of pages and the page reader, with comment threads beside it |
| Tickets | `shift+t` | the board, table and backlog views (`[`, `]`), a ticket's detail and its form |
| Milestones | `shift+m` | the milestones in order, with their dates and progress |
| Plans | `shift+p` | each plan's dependency graph, with tracing |
| Inbox | `shift+i` | the comments agents flagged for you, in Unread, Read and All views |

The project setting `startupPage` (`docs` or `board`) picks the page it opens on. With `hideDoneAfterDays` set, the Tickets page and the ticket pickers leave out Done tickets unchanged for longer than that many days; a picker still lists one already picked, and the command palette still finds them all. Settings has a screen of its own, on `,`.

## Tickets

The board shows a column per status outside the backlog category; `[` and `]` switch to the table, which `o` sorts, and to the backlog.

![The ticket board](../../../../../assets/readme/board.png)

![The ticket table](../../../../../assets/readme/table.png)

## Milestones

The Milestones page lists the milestones in their order, each with its date and how many of its tickets are complete. `enter` opens one: its tickets, its description and its progress. `p` opens a plan of its tickets.

![The Milestones page](../../../../../assets/readme/milestones.png)

![A milestone with its tickets and description](../../../../../assets/readme/milestone.png)

## Inbox

The Inbox lists the comments agents flagged for you, newest first, with the unread count on its tab. `enter` opens the page or ticket the comment is on; see [the Inbox](../../concepts/comments/#the-inbox).

![The Inbox with three unread comments](../../../../../assets/readme/inbox.png)

## Settings

`,` opens Settings from any screen: the project's settings and statuses, then yours, for every project: appearance, profile, keys and coding agents. See [settings and themes](../settings-and-themes/).

![The Appearance section of Settings](../../../../../assets/readme/settings.png)

## Filtering and full screen

`/` filters the list on any of the five pages. `escape` leaves the filter field and keeps the filter; `escape` again clears it. On the Docs page, `f` opens the selected page on a screen of its own.

## Refreshing

The TUI never refreshes on its own: no polling, no timers, no file watching. Press `ctrl+r` (`cmd+r` on macOS) when you want to see what an agent changed; changed items are marked with a dot.

## Opening a given screen

A ticket, a page, a milestone or a plan can be opened straight from the shell with its `open` command, such as `hacopa ticket open 12`; `escape` goes on to the startup page. An agent can hand you such a line after it changes something.
