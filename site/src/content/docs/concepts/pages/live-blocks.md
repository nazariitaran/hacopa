---
title: Live ticket blocks
description: "The :: blocks that draw the project's tickets, progress and plans on a page."
sidebar:
  order: 4
---

Live blocks use a single `::` line to embed real-time project data directly inside a wiki page: ticket lists, sortable tables, progress bars, and dependency plans. Because the TUI renders them from your project's current state, dashboards and release docs stay up to date automatically. Press `ctrl+r` to refresh after an agent or another session makes changes. The CLI prints `::` lines as written.

```hacopa
::progress milestone=MVP
::ticket-list status="In progress" limit=5
```

Attributes use `key=value` syntax, with quotes around values that contain spaces (such as `status="In progress"`). A `::` line works at up to three spaces of indentation outside code fences.

## Filtering tickets

`::ticket-list`, `::ticket-table`, and `::progress` accept the same filter attributes. When you supply more than one filter, a ticket must match all of them; with no filters, the block includes every ticket in the project.

| Attribute | Matches |
| --- | --- |
| `status` | A status name in the project (case-insensitive) |
| `category` | A status category: `backlog`, `unstarted`, `started`, or `complete` |
| `tag` | Tickets carrying that tag (case-insensitive) |
| `assignee` | Tickets assigned to that person or agent (case-insensitive) |
| `milestone` | A milestone name in the project (case-insensitive) |

Tickets appear in project rank order—the same order `hacopa ticket list` uses—and `limit` caps how many rows `::ticket-list` or `::ticket-table` displays. Notably, the `hideDoneAfterDays` project setting applies only to the Tickets page and pickers, never to live blocks, so milestone dashboards and progress bars always show complete counts.

If no tickets match, the block displays *No tickets*. Referencing a status or milestone that does not exist in the project is flagged as a problem on the page, as explained in [checking pages](../checking/).

## Ticket list

`::ticket-list` renders a compact single-line summary for each matching ticket: its status icon, ID, title, and assignee. Adding `limit=<n>` caps the visible rows and appends a line showing how many more tickets matched.

```hacopa
::ticket-list milestone=MVP
```

![A ticket list of the MVP milestone](../../../../../../assets/site/ticket-list.png)

Press `enter` or click any row to jump straight to that ticket's detail screen, then press `escape` to return to the page.

## Ticket table

`::ticket-table` displays matching tickets in a multi-column table. Alongside the shared filters and `limit`, it supports three display attributes:

- `columns`: comma-separated columns to show, in order, chosen from `id`, `title`, `status`, `milestone`, `tags`, `assignee`, and `updated` (all seven by default).
- `sort`: column to sort by (`status` and `milestone` follow the project's configured order, with tickets without a milestone last; omit to keep rank order).
- `desc`: `yes` or `no` (columns default to ascending order, except `updated`, which defaults to newest first).

```hacopa
::ticket-table milestone="Public beta" columns=id,title,status,assignee sort=status
```

![A ticket table sorted by status](../../../../../../assets/site/ticket-table.png)

With a row focused in the reader, press `o` to cycle the sort column (cycling past the last column returns to rank order) and `shift+o` to reverse the sort direction. Press `enter` or click a row to open the ticket. When a table is wider than the page, wider columns shrink first and truncate overflowing text with `…`.

## Progress

`::progress` draws a progress bar showing how many matching tickets are in a `complete` status, alongside the exact count. It accepts the five shared filter attributes.

```hacopa
**MVP**

::progress milestone=MVP

**Alerts**

::progress tag=alerts
```

![Two progress bars](../../../../../../assets/site/progress.png)

## Plan

`::plan` embeds a [plan's](../../plans/) dependency graph and swimlanes directly into the page, sized to the page width (wider plans clip cleanly at the right edge). The `name` attribute is required and matches plan names ignoring case.

```hacopa
::plan name="Beta launch"
```

![The Beta launch plan, with a lane per assignee](../../../../../../assets/site/plan.png)

Press `enter` or click the plan's name to open it in the full-screen plan view, where you can pan across lanes and trace dependencies.
