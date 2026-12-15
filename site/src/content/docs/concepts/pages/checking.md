---
title: Checking pages
description: "Problems in a page: how the reader shows them and how hacopa page check finds them."
sidebar:
  order: 7
---

hacopa never rejects a page save because of a typo or broken reference, so half-finished drafts are never lost. Instead, it flags mistakes right where they appear—whether that is a broken wiki link, an unknown block, an invalid attribute, a missing status or milestone, or an unreadable Mermaid line.

## Inline feedback in the TUI

When a page has problems, the reader shows a summary banner at the top listing each issue with its line number, and highlights them directly in the page: broken links render in red, and invalid blocks display a warning callout explaining why they could not be rendered.

```hacopa
See [[Install guide]].

::ticket-list status=Blocked

::: callout tone=loud
Freeze on Friday.
:::
```

![A page with three problems](../../../../../../assets/site/problems.png)

Saving a page in the built-in editor immediately tells you how many problems it contains. Likewise, renaming or moving a page or folder reports if the change left any wiki links pointing to the old path.

## Checking from the CLI

Use `hacopa page check` to validate pages in scripts, CI, or agent workflows:

- `hacopa page check` checks every live page in the project (add `--include-archived` to include archived pages too).
- `hacopa page check <ref>` checks a single page by ID or path.
- `hacopa page check --body -` reads a draft body from stdin and validates it before you save anything.

When `page check` finds a problem, it exits with the `validation` error code and lists each issue with its page, line number, rule name, and message. See `page check` in the [page commands reference](../../../cli/page/) for all flags.

## What the checker catches

The checker validates pages across four categories:

- **Markdown & block syntax** — unrecognized `:::` or `::` block names, stray closing `:::` fences, and unclosed blocks, code fences, or raw HTML comments/blocks at the end of a page (for example, opening `::: callout` without a closing `:::`).
- **Block attributes & nesting** — unknown attribute names, disallowed values (like `tone=loud` on a callout), missing required attributes (like `::plan` without `name`), misplaced child blocks (such as `::: tab` outside `::: tabs`), and nesting past the limit (100 levels for block quotes/lists or 32 levels for `:::` blocks).
- **Broken references** — `[[path]]` links to pages that do not exist, `[[#id]]` links to missing tickets, and live blocks referencing a `status`, `milestone`, or `::plan` name that does not exist in the project.
- **Mermaid diagrams** — unsupported lines inside one of the six rendered diagram types (`diagram-syntax`) and diagrams exceeding size limits (`diagram-too-large`).

For every rule name and a concrete example of each mistake, see the [full checker rule list in the page syntax reference](../../../cli/page-syntax/#checker-rules).
