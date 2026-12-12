---
title: Tickets and statuses
description: "Tickets, statuses and their categories, tags, assignees and dependencies."
---

A ticket has a title, a markdown description, a status, tags, an assignee, a milestone and the tickets it depends on. Tickets keep a manual order: new ones go last in their status, and you move them where you want them.

![The ticket board](../../../../../assets/readme/board.png)

## Statuses and categories

Every status belongs to one of four categories: `backlog`, `unstarted`, `started` and `complete`. A new project has these:

| Status | Category | |
| --- | --- | --- |
| Backlog | backlog | fixed: it cannot be renamed or removed, and is the only status in its category |
| To do | unstarted | the starting status of new tickets |
| In progress | started | |
| Done | complete | |

The other statuses can be added, renamed, reordered and removed, and any of them can be the starting status; see the [status commands](../../cli/status/). Removing a status moves its tickets to Backlog, or to a status you name. Filters and blocks can match a category instead of a status, so they keep working when you rename or add statuses, and a plan reads its cards' readiness from the category.

## Tags and assignees

Tags come and go with tickets: there is no list of tags to manage beyond renaming and deleting one everywhere. An assignee is a free-text name, a person's or an agent's.

## Dependencies

A ticket lists the tickets it waits for. hacopa refuses a ticket that depends on itself, on a ticket that does not exist, or a cycle, and names the shortest cycle it found. Dependencies do not stop a status change; they are what [plans](../plans/) and the readiness of a card are drawn from.

## Comments and history

A ticket carries a plain list of comments, where people and agents talk; see [comments](../comments/). Every change to a ticket's fields gives it a new etag, which lets an agent update it without overwriting a change it has not seen; see [working with agents](../../getting-started/working-with-agents/).

A ticket can be exported as standard markdown, with its metadata, description and comments.

![A ticket's detail with a description, dependencies and comments](../../../../../assets/readme/ticket.png)
