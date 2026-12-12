---
title: Pages and blocks
description: "Markdown pages in folders, with ::: blocks and [[wiki links]]."
sidebar:
  label: Overview
  order: 0
---

Pages are hacopa's wiki: markdown documents in a tree of folders, shown on the Docs page of the TUI. A page's name is unique in the project, ignoring case, and its path is its folders and its name: `guides/Install`.

![A docs page with progress bars and live ticket lists](../../../../../../assets/readme/docs.png)

On the Docs page, `n` makes a page in the selected folder, `shift+n` a folder, and `e` opens the selected page in the editor. An agent writes a page through the [page commands](../../cli/page/), sending the whole body each time.

## What a page holds

Pages and ticket descriptions are CommonMark with GFM tables, task lists, strikethrough and bare URLs. On top of that, hacopa adds:

- [wiki links](links/) to pages by path and to tickets by id;
- [`:::` blocks](layout-blocks/) that arrange markdown: callouts, tabs, details and columns;
- [`::` blocks](live-blocks/) that draw the project's live data: ticket lists and tables, progress bars and plans;
- [highlighted code](code/), and Mermaid flowchart, state, sequence, ER, C4 and mind map [diagrams](diagrams/).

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

The pages of this section show each of them with how the TUI draws it, starting with [markdown](markdown/). The [page syntax](../../cli/page-syntax/) reference lists every block and attribute.

## Problems

hacopa saves a page with mistakes in it and shows each one where it is: a link to nothing, a block it does not know, a status, milestone or plan the project lacks, a diagram it cannot read. Renaming or moving a page or a folder does not rewrite the links to it, so a rename can leave links pointing nowhere. [Checking pages](checking/) lists every rule, and how an agent checks a page before it saves it.

## Archiving

A page or a folder you no longer work on can be archived rather than deleted. Archiving a folder archives everything in it, and unarchiving it brings everything back. A page in an archived folder can also be unarchived on its own: it moves to the top level, and the folder stays archived. An archived page can be read, with its comments, and deleted, and nothing else: it cannot be edited, renamed, moved or commented on. It keeps its name, and links to it still work.

On the Docs page, `a` archives the selected page or folder and `shift+a` unarchives it, each after asking, and `[` and `]` switch between the Live and Archived views. Lists and checks leave archived pages out unless asked to include them.

## Exporting

A page can be exported as standard markdown, for a place that does not know hacopa's blocks: `:::` blocks become plain markdown, `::` blocks are filled with the project's data as it is now, a plan becomes a Mermaid flowchart and wiki links are resolved. See `page export` in the [page commands](../../cli/page/).
