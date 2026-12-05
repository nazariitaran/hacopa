---
title: Plans
description: "Saved sets of tickets drawn as a dependency graph."
sidebar:
  order: 6
---

A plan is a saved set of tickets drawn as their dependency graph, left to right: each ticket one step past the deepest of the tickets it waits for. Lanes per assignee are optional.

![A plan with lanes per assignee and one ticket traced](../../../../../assets/readme/plan.png)

## What a plan holds

A plan includes and excludes tickets by id and by milestone. The first rule that applies to a ticket decides:

1. its id is excluded: out;
2. its id is included: in;
3. its milestone is excluded: out;
4. its milestone is included: in;
5. otherwise it is in only when the plan includes nothing.

So a plan with no include holds every ticket, and an id adds a ticket from elsewhere or keeps one out.

```sh
hacopa plan create Rollout --include-milestone Launch --include 3 --exclude 7
hacopa plan update 1 --lanes assignee
hacopa plan show Rollout
```

## Readiness

Each card shows its readiness, from its status category and its dependencies: `done` (complete), `in-progress` (started), `blocked` while a ticket it depends on is not complete, otherwise `ready`. A ticket outside the plan that one in it depends on is drawn as an outside card, so you see what the plan waits for.

`hacopa plan show --json` gives an agent the same layout, so it can pick a ready ticket, and `hacopa plan trace <plan> <ticket>` lists what a ticket needs and what it unblocks. In the TUI, select a card to trace it.

A page can draw a plan with `::plan name=Rollout`.
