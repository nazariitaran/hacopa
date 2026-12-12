---
title: Markdown
description: "The markdown of pages and descriptions: CommonMark with GFM tables, task lists and strikethrough."
sidebar:
  order: 1
---

Pages, ticket descriptions, and milestone and plan descriptions are all written in one markdown: CommonMark with GitHub Flavored Markdown tables, task lists, strikethrough and bare URLs. On top of it, hacopa adds [wiki links](../links/), [callouts, tabs, details and columns](../layout-blocks/), [live ticket blocks](../live-blocks/), [highlighted code](../code/) and [diagrams](../diagrams/).

The TUI draws it all itself, in the terminal's own cells, so a page looks the same in any terminal. The CLI prints a body as it was written.

![A page on the Docs page, with a callout, a progress bar and two ticket lists in columns](../../../../../../assets/site/docs-page.png)

## What it reads

```hacopa
# Release notes

Beacon **0.4** adds *TLS expiry* checks, drops ~~ping-only~~ hosts and ships `beacon check --once`. See the [changelog](https://example.com/changelog).

## What changed

- TLS checks warn 14 days before a certificate expires
- Retries back off: 5 s, 30 s, then 2 min
  1. set `retries` on the check
  2. reload the runner

> Results older than 90 days are pruned on start.

| Check | Interval | Timeout |
| :--- | ---: | :---: |
| HTTP | 30 s | 10 s |
| TLS | 1 h | 10 s |

### Before the release

- [x] Write the migration
- [x] Update the install script
- [ ] Run the soak test
```

![The release notes page in the reader](../../../../../../assets/site/markdown.png)

- Headings `#` to `######`, and setext headings underlined with `===` or `---`.
- Emphasis, strong, strikethrough and inline code.
- Bullet and ordered lists, nested, and block quotes.
- Tables, with columns aligned by the colons of the divider row; `\|` writes a pipe inside a cell.
- Links: inline, reference-style, autolinks in `<...>`, and bare URLs such as `https://example.com`, `www.example.com` or `user@example.com`.
- Hard line breaks (a trailing `\` or two spaces) and thematic breaks (`---`, `***`).
- Front matter between `---` lines at the top of a page is left out of the drawing.

## Task lists

A list item that starts with `[ ]` or `[x]` is a task. On a page in the TUI, `enter`, `space` or a click on a task ticks or unticks it, and hacopa saves the page by rewriting only that line, so ticks in a row never lose one another. In the descriptions of tickets, milestones and plans, tasks are read-only.

## What shows as written

hacopa does not draw these; they show as plain text:

- raw HTML, inline or as a block, and HTML comments;
- images: an image shows its alt text, or its path when the alt text is empty;
- math (`$x$`, `$$`), footnotes, definition lists, `{#id}` attributes and emoji shortcodes.

## Moving around a page

The reader scrolls with the arrow keys, `pageup` and `pagedown`, and the mouse wheel. Everything on a page you can act on (a link, a task, a tab row, an expander, a ticket in a list, a diagram) is a stop: `tab` and `shift+tab` walk the stops on screen, `enter` acts on the focused one, and a click acts on the one under the mouse. `v` starts selecting text with the keyboard, and `c` comments on the selection; see [comments](../../comments/).

The [page syntax](../../../cli/page-syntax/) reference lists every construct, and `hacopa syntax` prints it. In the TUI, the command palette (`ctrl+k`) opens the same reference as **Syntax reference**.
