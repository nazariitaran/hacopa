---
title: Markdown
description: "The markdown of pages and descriptions: CommonMark with GFM tables, task lists and strikethrough."
sidebar:
  order: 1
---

Pages, ticket descriptions, and milestone and plan descriptions all use the same Markdown dialect: CommonMark plus GitHub Flavored Markdown tables, task lists, strikethrough, and bare URLs. On top of that foundation, hacopa supports [wiki links](../links/), [layout blocks](../layout-blocks/), [live ticket blocks](../live-blocks/), [highlighted code](../code/), and [Mermaid diagrams](../diagrams/).

The TUI renders Markdown directly into terminal cells, so pages look consistent across terminals. The CLI prints raw page bodies exactly as stored.

![A page on the Docs page, with a callout, a progress bar and two ticket lists in columns](../../../../../../assets/site/docs-page.png)

## Supported Markdown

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

- Headings `#` through `######`, plus setext headings underlined with `===` or `---`.
- Emphasis (`*italic*`), strong (`**bold**`), strikethrough (`~~old~~`), and inline code.
- Nested bullet and ordered lists, as well as block quotes.
- GFM tables with column alignment set by colons in the divider row; escape a literal pipe inside a cell with `\|`.
- Inline links, reference-style links, autolinks in `<...>`, and bare URLs or addresses such as `https://example.com`, `www.example.com`, and `user@example.com`.
- Hard line breaks (a trailing `\` or two spaces) and horizontal rules (`---`, `***`).
- Leading YAML front matter between `---` lines at the top of a page is stripped cleanly from the rendered view without shifting line numbers in error reports.

## Interactive task lists

Any list item beginning with `[ ]` or `[x]` renders as a checkbox. On a wiki page in the TUI, pressing `enter`, `space`, or clicking a checkbox toggles it in place. hacopa saves the change by rewriting only that single line, so toggling several items in a row never clobbers other edits. Inside ticket, milestone, and plan descriptions, task lists are read-only.

## Not rendered

hacopa intentionally keeps rendering predictable and safe, so the following constructs display as plain text rather than being executed or transformed:

- Raw HTML (inline or block) and HTML comments.
- Images, which render as their alt text (or their path if the alt text is empty).
- Math (`$x$`, `$$`), footnotes, definition lists, `{#id}` heading attributes, and emoji shortcodes.

## Reading and navigating in the TUI

Scroll any page with the arrow keys, `pageup` and `pagedown`, or the mouse wheel. Every interactive element on screen—links, checkboxes, tab bars, collapsible details, tickets inside live lists, and diagrams—acts as a keyboard stop:

- Press `tab` and `shift+tab` to move between stops on screen.
- Press `enter` (or `space` for checkboxes and expanders) to activate the focused stop, or click it directly with the mouse.
- Press `v` to start keyboard text selection and `c` to leave an inline comment on the selected passage, as described in [comments](../../comments/).

For the full grammar, check the [page syntax reference](../../../cli/page-syntax/) or run `hacopa syntax`. Inside the TUI, open the command palette with `ctrl+k` and choose **Syntax reference** to read it without leaving the app.
