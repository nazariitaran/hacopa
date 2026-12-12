---
title: Plans
description: "Saved sets of tickets drawn as a dependency graph."
---

A plan is a saved set of tickets drawn as their dependency graph, left to right: each ticket one step past the deepest of the tickets it waits for. Lanes per assignee are optional.

![A plan with lanes per assignee and one ticket traced](../../../../../assets/readme/plan.png)

## The filter

A plan's filter picks its tickets. A plan with no filter holds every ticket.

```text
milestone in ("Launch", "Beta") and tag != "docs"
(assignee = "ada" or tag = "urgent") and id not in (12, 40)
milestone = none or tag = none
```

A comparison names a field, an operator and a value:

| Field | Takes | Holds a ticket whose |
| --- | --- | --- |
| `milestone` | a quoted name, or `none` | milestone is that one; `none`: in no milestone |
| `assignee` | a quoted name, or `none` | assignee is that one; `none`: unassigned |
| `tag` | a quoted name, or `none` | tags include that one; `none`: no tags |
| `title` | quoted text | whole title is that text |
| `id` | a ticket id, unquoted | id is that one |

| Operator | Holds a ticket that |
| --- | --- |
| `=` | matches the value |
| `!=` | does not match it |
| `in (…)` | matches any value in the list, as in `tag in ("ui", "api")` |
| `not in (…)` | matches none of them |

`and` and `or` join comparisons, `and` binding tighter than `or`, and parentheses group. A filter can run over several lines.

- Names and titles match ignoring case, and a title matches only in full. Keywords and fields ignore case too.
- A quoted value is never blank, stays on one line, and escapes only `\"` and `\\` with a backslash.
- `!=` and `not in` are plain negation: `milestone != "Beta"` holds the tickets in no milestone as well, and `tag != "ui"` the tickets with no tags.
- Statuses are not a field. A plan holds tickets of every status, and its cards show where each one is; see [readiness](#readiness).

### Saving a filter

A filter that does not parse is refused, with the line and column of the mistake. So is one that names a ticket id, a title or a milestone the project lacks; a tag or an assignee need not exist yet. Both fail with the code `validation` and the rule `plan-filter`.

Renaming a milestone or a tag rewrites the filters that name it. Deleting a ticket or a milestone leaves the filters as they are: the plan then warns that its filter names something that does not exist, and saving the filter again keeps the name it already had.

## Readiness

Each card shows its readiness, from its status category and its dependencies: `done` (complete), `in-progress` (started), `blocked` while a ticket it depends on is not complete, otherwise `ready`. A ticket outside the plan that one in it depends on is drawn as an outside card, so you see what the plan waits for.

In the TUI, select a card to trace it: what it needs and what it unblocks. An agent reads the same layout and traces through the [plan commands](../../cli/plan/), so it can pick a ready ticket.

A page can draw a plan with a [`::plan` block](../pages/live-blocks/).
