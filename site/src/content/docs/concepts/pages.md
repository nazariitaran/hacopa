---
title: Pages and blocks
description: "Markdown pages in folders, with ::: blocks and [[wiki links]]."
sidebar:
  order: 3
---

Pages are hacopa's wiki: markdown documents in a tree of folders, shown on the Docs page of the TUI. A page's name is unique in the project, ignoring case, and its path is its folders and its name: `guides/Install`.

![A docs page with progress bars and live ticket lists](../../../../../assets/readme/docs.png)

## The markdown

Pages and ticket descriptions are CommonMark with GFM tables, task lists, strikethrough and bare URLs. On top of that, hacopa adds:

- `[[wiki links]]` to pages by path (`[[guides/Install]]`, or `[[Changelog]]` for a top-level page), ignoring case, and to tickets (`[[#12]]`), with an optional label after `|`;
- `:::` blocks that hold markdown: tabs, details, callouts and columns;
- `::` blocks that draw the project's live data: ticket lists and tables, progress bars and plans;
- highlighted code blocks, and Mermaid flowchart, state, C4 and sequence diagrams.

```hacopa
# Release plan

Read [[Setup|the setup guide]] and check [[#12]].

::: callout tone=warning Freeze
Only release blockers land after Friday.
:::

::progress milestone=Beta
::ticket-list status="In progress" limit=5
::plan name=Release
```

The [page syntax](../../cli/page-syntax/) lists every block and attribute; `hacopa syntax` prints the same.

## Checking a page

`hacopa page check` finds links to pages or tickets that do not exist, malformed or unknown blocks, unknown statuses, milestones or plans in a block, and diagrams that do not parse. It checks one page, every page, or a body on stdin before it is saved, so an agent can check what it wrote:

```sh
printf 'See [[Missing]].\n' | hacopa page check --body -
hacopa page check
```

Renaming or moving a page or a folder does not rewrite the links to it; `page check` finds the ones left pointing nowhere, and names the path of a page with the link's last name.
