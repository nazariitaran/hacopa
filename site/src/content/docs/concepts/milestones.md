---
title: Milestones
description: "Group tickets into ordered releases or deliverables with target dates, descriptions, and live progress."
---

A milestone groups tickets into a named release, phase, or deliverable — such as `v1.0`, `Auth rewrite`, or `Beta launch`. Unlike tags (which work as free-form labels across any number of tickets) or [plans](../plans/) (which build dynamic dependency graphs from a filter query), a milestone is an explicit bucket: each ticket belongs to at most one milestone, assigned directly on the ticket.

## Dates, descriptions, and progress

Each milestone can carry an optional target date (`YYYY-MM-DD`) and a markdown description for scope notes or release goals. Milestones keep a manual order that you set — the target date is informational and does not sort the list.

Progress is computed automatically from the milestone's tickets: every ticket in a `complete`-category status counts as done. That progress appears on the Milestones page (`shift+m`) and anywhere you embed a `::progress` block in [Docs](../pages/live-blocks/).

## Working with milestones in the TUI

On the Milestones page (`shift+m`), press `n` to create a milestone, `e` to edit its name, date, or description, `shift+up` and `shift+down` to reorder milestones, and `delete` or `backspace` to delete one.

Press `enter` on a milestone to open its detail screen, which shows its tickets in rank order alongside its description (`d` opens the full description). From there, `enter` opens any ticket directly.

Press `p` — either from the Milestones list or inside a milestone's detail screen — to open a live dependency [plan](../plans/) of that milestone's tickets right away, without creating a saved plan first. You get the full dependency graph, upstream/downstream tracing, and readiness badges immediately.

![A milestone with its tickets and description](../../../../../assets/readme/milestone.png)

## Renaming and deleting

Renaming a milestone updates every ticket assigned to it and automatically rewrites any saved plan [filter](../plans/#the-filter) that references the old name.

Deleting a milestone unassigns it from all of its tickets while leaving the tickets themselves untouched. Any saved plan filter that referenced the deleted milestone is kept as written so you do not lose the rest of the query; that plan displays a warning pointing out the missing milestone until you edit the filter.

Agents and scripts can manage milestones through [`hacopa milestone`](../../cli/milestone/).
