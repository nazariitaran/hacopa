---
title: Plans
description: "Visualize ticket dependencies as a left-to-right graph, trace blockers, and slice work with plan filters."
---

Boards and tables tell you what status a ticket is in, but they do not show what is blocking what. A plan draws a set of tickets as a left-to-right dependency graph: each ticket sits one column past the deepest ticket it depends on, making the critical path and parallel workstreams easy to see. You can view the graph as a single flow or split it into horizontal lanes by assignee.

Plans come in two forms: **saved plans** on the Plans page (`shift+p`), defined by a reusable filter query and optional markdown description, and **on-the-fly milestone plans**, opened by pressing `p` on any [milestone](../milestones/) when you want to inspect that release's dependencies without saving a plan first.

![A plan with lanes per assignee and one ticket traced](../../../../../assets/readme/plan.png)

## Exploring a plan in the TUI

In a plan view, move between cards with the arrow keys, pan around large graphs with `shift+arrows` (or the mouse wheel), and resize cards with `+`, `-`, and `0` (fit to screen).

Selecting a card traces its dependency chain: everything upstream that it depends on and everything downstream that it unblocks stays highlighted while unrelated cards dim. Press `escape` to clear the trace.

Press `enter` on any card to open that ticket's detail screen, `d` to toggle the plan's description overlay, `e` to edit a saved plan's filter or lanes, and `x` to remove the selected ticket from a saved plan (this updates the plan's filter and leaves the ticket itself unchanged).

## Readiness

Each card displays its readiness, derived from its status category and the state of its dependencies:

- **Done**: the ticket is in a `complete`-category status.
- **In progress**: the ticket is in a `started`-category status.
- **Ready**: the ticket is in `unstarted` or `backlog`, and every ticket it depends on is complete.
- **Blocked**: the ticket is in `unstarted` or `backlog`, and at least one dependency is still incomplete.

When a ticket inside a plan depends on a ticket excluded by the plan's filter, hacopa draws that dependency as an **outside card** so you still see what the plan is waiting on.

From the CLI, agents can query the same upstream and downstream chain with [`hacopa plan trace`](../../cli/plan/) to see what a ticket depends on, what is ready to work on, or what finishing it will unblock. You can also embed any saved plan inside a doc page with a [`::plan` block](../pages/live-blocks/).

## The filter

A saved plan's filter chooses which tickets appear in the graph. Leave the filter blank to include every ticket in the project.

Here are a few common filters:

```text
milestone = "v1.0"
milestone in ("Launch", "Beta") and tag != "docs"
(assignee = "ada" or tag = "urgent") and id not in (12, 40)
milestone = "v1.0" and assignee = none
milestone = none or tag = none
```

Those examples select a single milestone, combine two milestones while excluding a tag, group an `or` clause while omitting specific ticket IDs, find unassigned work in a release, and catch tickets missing a milestone or tags.

Every comparison pairs a field, an operator, and a value:

| Field | Accepts | Matches tickets whose |
| --- | --- | --- |
| `milestone` | a quoted name, or `none` | milestone matches that name (`none`: no milestone) |
| `assignee` | a quoted name, or `none` | assignee matches that name (`none`: unassigned) |
| `tag` | a quoted name, or `none` | tags include that name (`none`: no tags) |
| `title` | quoted text | full title matches that text |
| `id` | an unquoted ticket ID | ID matches that number |

| Operator | Matches tickets that |
| --- | --- |
| `=` | match the value |
| `!=` | do not match the value |
| `in (…)` | match any value in the list, such as `tag in ("ui", "api")` |
| `not in (…)` | match none of the values in the list |

Filter syntax rules:

- Combine comparisons with `and` and `or` (`and` binds tighter than `or`), group with parentheses, and split long filters across multiple lines if you like.
- Field names, keywords (`and`, `or`, `in`, `not`, `none`), and values match case-insensitively. `title` always matches the entire ticket title.
- `none` is valid for `milestone`, `assignee`, and `tag`, and invalid for `title` and `id`.
- Quoted values must be non-empty, stay on a single line, and only escape `\"` and `\\`.
- `!=` and `not in` are strict negation: `milestone != "Beta"` also matches tickets with no milestone, and `tag != "ui"` also matches tickets with no tags.
- Status is intentionally not a filter field — a plan includes tickets across all statuses so you can see finished, active, ready, and blocked work together (see [Readiness](#readiness)).

### Validation and renames

When you save a filter, hacopa checks the syntax (reporting the line and column of any error) and verifies that every referenced milestone, ticket ID, and ticket title exists in the project. Tags and assignees do not need to exist yet. Invalid filters fail with error code `validation` and rule `plan-filter`.

Renaming a milestone or a tag automatically rewrites every saved plan filter that references it. Deleting a milestone or ticket — or changing a ticket's title — leaves existing filters as written so nothing is silently altered; the plan displays a warning naming the missing reference, and saving the filter again still permits keeping that existing reference until you choose how to update it.
