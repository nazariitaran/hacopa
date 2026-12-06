---
title: Pages of the TUI
description: "Tickets, Docs, Inbox, Milestones and Plans."
sidebar:
  order: 1
---

Run `hacopa` with no command, or with only `--project <name>`, in a terminal to open the TUI. It has five pages, each a key away:

| Page | Key | What it shows |
| --- | --- | --- |
| Tickets | `shift+t` | the board, table and backlog views (`1`, `2`, `3`), a ticket's detail and its form |
| Docs | `shift+d` | the folder tree of pages and the page reader, with comment threads beside it |
| Inbox | `shift+i` | every open comment thread of the project |
| Milestones | `shift+m` | the milestones in order, with their dates and progress |
| Plans | `shift+p` | each plan's dependency graph, with tracing |

The project setting `startupPage` (`board` or `docs`) picks the page it opens on. With `hideDoneAfterDays` set, the Tickets page and the ticket pickers leave out Done tickets unchanged for longer than that many days; a picker still lists one already picked, and the command palette still finds them all. Settings has a screen of its own, on `,`.

![The ticket board](../../../../../assets/readme/board.png)

## Refreshing

The TUI never refreshes on its own: no polling, no timers, no file watching. Press `ctrl+r` (`cmd+r` on macOS) when you want to see what an agent changed; changed items are marked with a dot.

## Opening a given screen

`hacopa ticket open`, `page open`, `milestone open` and `plan open` start the TUI on that thing; `escape` goes on to the startup page. An agent can hand you such a line after it changes something:

```sh
hacopa ticket open 12 --project my-app
hacopa page open "guides/Install" --project my-app
```
