---
title: Pages and blocks
description: "Markdown pages in folders, with ::: blocks and [[wiki links]]."
sidebar:
  order: 3
---

Pages are hacopa's wiki: markdown documents in a tree of folders, shown on the Docs page of the TUI. A page's name is unique in the project, ignoring case, and its path is its folders and its name: `guides/Install`.

![A docs page with progress bars and live ticket lists](../../../../../assets/readme/docs.png)

## Creating and editing pages

On the Docs page, `n` makes a page in the selected folder, `shift+n` a folder, and `e` opens the selected page in the editor. From the CLI, a page's body comes on stdin, whole:

```sh
hacopa folder create guides
printf '# Install\n\nRun the setup first.\n' | hacopa page create Install --folder guides --body -
printf '# Install\n\nRun the setup, then restart.\n' | hacopa page update 1 --body -
```

`page update` takes the page's id, which `page create` and `page list --json` give, and replaces the whole body.

## The markdown

Pages and ticket descriptions are CommonMark with GFM tables, task lists, strikethrough and bare URLs. On top of that, hacopa adds:

- `[[wiki links]]` to pages by path and to tickets by id;
- `:::` blocks that arrange markdown: callouts, tabs, details and columns;
- `::` blocks that draw the project's live data: ticket lists and tables, progress bars and plans;
- highlighted code blocks, and Mermaid flowchart, state, sequence, ER, C4 and mind map diagrams.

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

[Writing pages](../../writing/markdown/) shows each of them with how the TUI draws it, and the [page syntax](../../cli/page-syntax/) reference lists every block and attribute; `hacopa syntax` prints the same.

## Archiving

A page or a folder you no longer work on can be archived rather than deleted. Archiving a folder archives everything in it, and unarchiving it brings everything back. A page in an archived folder can also be unarchived on its own: it moves to the top level, and the folder stays archived. An archived page can be read, with its comments, and deleted, and nothing else: it cannot be edited, renamed, moved or commented on. It keeps its name, and links to it still work.

On the Docs page, `a` archives the selected page or folder and `shift+a` unarchives it and selects it in the Live view, each after asking, and `[` and `]` switch between the Live and Archived views, each keeping its place in the tree. In the CLI, `page archive`, `folder archive` and their `unarchive` twins do the same, and `page list`, `folder list`, `page check` and `comment list` leave archived pages out unless given `--include-archived`.

```sh
hacopa folder archive 3
hacopa page list --include-archived
```

## Exporting

`hacopa page export` writes a page as standard markdown, for a place that does not know hacopa's blocks. `:::` blocks become plain markdown, `::` blocks are filled with the project's data as it is now, a plan becomes a Mermaid flowchart and `[[wiki links]]` are resolved. It prints the result, or writes it to the file `--output` names.

```sh
hacopa page export guides/Install --output install.md
```

## Checking a page

`hacopa page check` finds links to pages or tickets that do not exist, malformed or unknown blocks, unknown statuses, milestones or plans in a block, and diagrams that do not parse. It checks one page, every page, or a body on stdin before it is saved, so an agent can check what it wrote:

```sh
printf 'See [[Missing]].\n' | hacopa page check --body -
hacopa page check
```

Renaming or moving a page or a folder does not rewrite the links to it; `page check` finds the ones left pointing nowhere, and names the path of a page with the link's last name. See [checking pages](../../writing/checking/) for every rule.
