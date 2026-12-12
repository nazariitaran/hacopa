---
title: Live ticket blocks
description: "The :: blocks that draw the project's tickets, progress and plans on a page."
sidebar:
  order: 4
---

A `::` block is one line that draws the project's live data: a list or a table of tickets, a progress bar, or a plan. It is drawn from the tickets the TUI holds, so it changes with them; press `ctrl+r` after an agent's change, as anywhere in the TUI. The CLI prints the line as written.

```hacopa
::progress milestone=MVP
::ticket-list status="In progress" limit=5
```

As on a `:::` line, `key=value` pairs are attributes and a value with spaces is quoted. A `::` line counts at an indent of up to three spaces, outside code.

## Choosing tickets

`ticket-list`, `ticket-table` and `progress` take the same filters, and a ticket shows when it matches every filter given. With no filter, a block counts every ticket of the project.

| Attribute | Matches |
| --- | --- |
| `status` | a status by name, ignoring case; it must exist in the project |
| `category` | a status category: `backlog`, `unstarted`, `started` or `complete` |
| `tag` | a ticket with that tag, ignoring case |
| `assignee` | the assignee, ignoring case |
| `milestone` | a milestone by name, ignoring case; it must exist in the project |

Tickets come in the project's rank order, as `hacopa ticket list` lists them. A block that matches no ticket says *No tickets*. A status or a milestone the project does not have is a problem, reported on the page; see [checking pages](../checking/).

## Ticket list

`::ticket-list` draws one line per ticket: its status icon, its id, its title and its assignee. `limit` shows at most that many, with a line saying how many more there are.

```hacopa
::ticket-list milestone=MVP
```

![A ticket list of the MVP milestone](../../../../../../assets/site/ticket-list.png)

`enter` or a click on a ticket opens its detail; `escape` comes back to the page.

## Ticket table

`::ticket-table` draws the tickets as a table. It takes the filters and `limit`, and:

- `columns`: the columns to show, in order, from `id`, `title`, `status`, `milestone`, `tags`, `assignee` and `updated`; all of them by default.
- `sort`: the column to sort by. `status` and `milestone` sort in the project's order, with tickets without a milestone last. Without it, the table keeps rank order.
- `desc`: `yes` or `no`. By default, a column sorts ascending, and `updated` newest first.

```hacopa
::ticket-table milestone="Public beta" columns=id,title,status,assignee sort=status
```

![A ticket table sorted by status](../../../../../../assets/site/ticket-table.png)

With a row focused, `o` sorts by the next column, past the last back to rank order, and `shift+o` reverses the sort. `enter` or a click on a row opens the ticket. Columns that do not fit the page's width shrink, widest first, and cut their text with `…`.

## Progress

`::progress` draws a bar of how many of the matching tickets are in a `complete` status, with the count beside it. It takes the filters only.

```hacopa
**MVP**

::progress milestone=MVP

**Alerts**

::progress tag=alerts
```

![Two progress bars](../../../../../../assets/site/progress.png)

## Plan

`::plan` draws a [plan](../../plans/)'s dependency graph, with its lanes, at the page's width; a plan wider than the page is cut at its right edge. `name` names the plan, ignoring case, and is required.

```hacopa
::plan name="Beta launch"
```

![The Beta launch plan, with a lane per assignee](../../../../../../assets/site/plan.png)

`enter` or a click on the plan's name opens it in the plan view, where it can be panned and traced.
