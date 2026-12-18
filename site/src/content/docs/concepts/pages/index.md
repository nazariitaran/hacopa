---
title: Pages and blocks
description: "Markdown pages in folders, with ::: blocks and [[wiki links]]."
sidebar:
  label: Overview
  order: 0
---

Specs, architecture notes, runbooks, and release checklists belong next to the work they describe. Pages are hacopa's built-in wiki: Markdown documents organized in folders on the Docs page, where live progress bars, ticket lists, and `[[wiki links]]` stay in sync with the rest of your project.

![A docs page with progress bars and live ticket lists](../../../../../../assets/readme/docs.png)

## Organization and naming

Page names are unique across the project, ignoring case, while folders group them into paths like `guides/Install` or `architecture/Check runner`. Even though every page has a unique name, wiki links always use the full path so links mirror your folder structure and stay unambiguous as a project grows.

## Managing and editing pages in the TUI

On the Docs page, you can build and maintain the folder tree without leaving the terminal:

- `n` creates a new page in the selected folder, and `shift+n` creates a folder.
- `e` opens the selected page in hacopa's built-in TUI Markdown editor (not an external `$EDITOR`). Press `ctrl+s` (`cmd+s` on macOS) to save and `escape` to close. If an agent or another session modified the page while you were editing, hacopa detects the etag conflict and asks whether to overwrite, reload, or keep editing. On save, a notice also reports how many page-check problems the page has, if any.
- `r` renames the selected page or folder, `m` moves it to another folder, and `delete` or `backspace` deletes it after confirmation.
- `a` archives the selected page or folder, `shift+a` unarchives it, and `[` / `]` switch between the **Live** and **Archived** views.

Agents read and write pages through the [page commands](../../cli/page/), sending the full body on each update.

## Finding text in a page

Press `ctrl+f` (or whatever shortcut you bind to `reader.find` in [keybindings](../../getting-started/keys/#rebinding-keys)) to open the floating search box in the top-right corner of any document reader. It works while reading a page, directly from the Docs tree when a page is shown beside it, from an open comment thread panel, and inside ticket, plan, and milestone descriptions as well as the syntax reference.

![In-document search highlighting matches in a page with the floating search box in the top-right corner](../../../../../../assets/site/find.png)

Matches update as you type, ignoring case, with the current occurrence highlighted and counted in the box (`3/5`, or `0/0` when nothing matches). Press `enter` or `down` for the next match and `up` or `shift+enter` for the previous one; stepping wraps around the document and automatically opens closed `::: details` expanders or switches `::: tabs` when a match is hidden inside one. Clicking back into the page keeps the search box and highlights visible while you scroll or read, `ctrl+f` focuses the input again, and `escape` closes search and clears the highlights.

## Beyond standard Markdown

Pages and ticket descriptions support CommonMark with GFM tables, task lists, strikethrough, and bare URLs. On top of that, hacopa adds:

- [wiki links](links/) to pages by path and to tickets by ID;
- [`:::` layout blocks](layout-blocks/) for callouts, tabs, collapsible details, and multi-column layouts;
- [`::` live blocks](live-blocks/) that embed live ticket lists, sortable ticket tables, progress bars, and plans;
- [syntax-highlighted code](code/) and native terminal rendering for Mermaid [diagrams](diagrams/) (flowcharts, sequence, state, ER, C4, and mind maps).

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

The rest of this section walks through each feature alongside how the TUI renders it, starting with [Markdown](markdown/). For a compact grammar of every block and attribute, check the [page syntax reference](../../cli/page-syntax/).

## Catching broken links and syntax problems

hacopa never blocks you from saving a page with mistakes. Broken links, unknown blocks, missing statuses or milestones, and unreadable diagram lines are saved as-is and flagged inline in the reader. Renaming or moving a page or folder does not rewrite links pointing to it, so hacopa tells you right away if a rename or move broke any links. See [checking pages](checking/) for how inline diagnostics and `hacopa page check` work.

## Archiving

When a page or folder is no longer active, archive it instead of deleting it. Archiving a folder archives everything inside it, and unarchiving brings the whole subtree back. You can also unarchive a single page from an archived folder: it moves to the top level while the folder remains archived.

Archived pages remain readable (along with their comments) and deletable, and existing links to them still work, but they cannot be edited, renamed, moved, or commented on. Their names stay reserved so nothing else collides with them, and listings or checks skip archived pages unless you pass `--include-archived`.

## Exporting to standard Markdown

To share a page outside hacopa, run `hacopa page export <ref> [--output <path>]` from the [page commands](../../cli/page/). Export produces portable standard Markdown: `:::` layout blocks convert cleanly to plain Markdown, `::` live blocks are replaced with a snapshot of the project's current tickets, `::plan` blocks become Mermaid flowcharts, and wiki links are resolved.
