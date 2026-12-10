---
title: Plans
description: "Saved sets of tickets drawn as a dependency graph."
sidebar:
  order: 6
---

A plan is a saved set of tickets drawn as their dependency graph, left to right: each ticket one step past the deepest of the tickets it waits for. Lanes per assignee are optional.

![A plan with lanes per assignee and one ticket traced](../../../../../assets/readme/plan.png)

## What a plan holds

A plan's filter picks its tickets. It compares a ticket's `milestone`, `title`, `id`, `tag` and `assignee` with `=`, `!=`, `in (…)` and `not in (…)`, and joins comparisons with `and` and `or`; `and` binds tighter than `or`, and parentheses group. Names and titles go in double quotes and match ignoring case.

```text
milestone in ("Launch", "Beta") and tag != "docs"
(assignee = "ada" or tag = "urgent") and id not in (12, 40)
milestone = none or tag = none
```

`none` is the empty value: `milestone = none` holds the tickets in no milestone, `assignee = none` the unassigned ones and `tag = none` those with no tags. `!=` is plain negation, so `milestone != "Beta"` holds the tickets in no milestone as well. A ticket has several tags: `tag = "ui"` holds the tickets that have it, `tag != "ui"` those that lack it.

A plan with no filter holds every ticket.

```sh
hacopa plan create Rollout --filter 'milestone = "Launch" and id != 7 or id = 3'
hacopa plan update 1 --lanes assignee
hacopa plan show Rollout
```

On save, a filter that names a ticket id, a title or a milestone the project lacks is refused, with the line and column. A tag or an assignee need not exist yet. Renaming a milestone or a tag rewrites the filters that name it. Deleting a ticket or a milestone leaves the filters as they are: the plan then warns that its filter names something that does not exist.

## Readiness

Each card shows its readiness, from its status category and its dependencies: `done` (complete), `in-progress` (started), `blocked` while a ticket it depends on is not complete, otherwise `ready`. A ticket outside the plan that one in it depends on is drawn as an outside card, so you see what the plan waits for.

`hacopa plan show --json` gives an agent the same layout, so it can pick a ready ticket, and `hacopa plan trace <plan> <ticket>` lists what a ticket needs and what it unblocks. In the TUI, select a card to trace it.

A page can draw a plan with `::plan name=Rollout`.
