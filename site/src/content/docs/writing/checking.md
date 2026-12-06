---
title: Checking pages
description: "Problems in a page: how the reader shows them and how hacopa page check finds them."
sidebar:
  order: 7
---

hacopa saves a page with mistakes in it, so a half-written page is never lost, and shows each mistake where it is. A mistake is a problem: a link to nothing, a block it does not know, an attribute value it does not take, a status, milestone or plan the project lacks, or a diagram line it cannot read.

## In the TUI

The reader lists a page's problems in a line above it, each with its line number, and marks each one in place: a broken link in red, and a block it cannot draw as a warning with the reason.

```hacopa
See [[Install guide]].

::ticket-list status=Blocked

::: callout tone=loud
Freeze on Friday.
:::
```

![A page with three problems](../../../../../assets/site/problems.png)

Saving a page in the editor says how many problems it has, and so does renaming or moving a page or a folder that leaves links pointing nowhere.

## With the CLI

`hacopa page check` checks one page by its path, every page of the project, or a body on stdin before it is saved. It exits 1 with the code `validation` when it finds a problem, and `--json` lists each one with its page, line, rule and message, so an agent can check what it wrote before it saves:

```sh
printf 'See [[Install guide]].\n' | hacopa page check --body - --json
hacopa page check guides/Install
hacopa page check
```

```json
{"error":{"code":"validation","message":"1 problem, first at line 1 (unknown-page): no page is at \"Install guide\"","details":{"rule":"page-problems","problems":[{"page":null,"line":1,"rule":"unknown-page","message":"no page is at \"Install guide\""}]}}}
```

## Rules

| Rule | Problem |
| --- | --- |
| `unknown-block` | a `:::` or `::` block with a name hacopa does not know |
| `stray-close` | a bare `:::` with no block open |
| `unclosed-block` | a `:::` block still open at the end of the page |
| `unclosed-fence` | a code fence still open at the end of the page |
| `unclosed-html` | an HTML comment or block still open at the end of the page |
| `too-deep` | quotes or lists nested past 100 levels, or blocks past 32 |
| `unknown-attribute` | an attribute the block does not take |
| `bad-value` | a value the attribute does not allow |
| `missing-attribute` | a block without an attribute it requires, such as `::plan` without `name` |
| `misplaced-block` | a block where it cannot stand, such as a `tab` outside `tabs` |
| `diagram-syntax` | a line of a drawn Mermaid diagram that hacopa does not read |
| `diagram-too-large` | a Mermaid diagram over a limit |
| `unknown-status` | a `status` attribute naming a status the project does not have |
| `unknown-milestone` | a `milestone` attribute naming a milestone the project does not have |
| `unknown-plan` | a `::plan` naming a plan the project does not have |
| `unknown-page` | a `[[path]]` link to no page |
| `unknown-ticket` | a `[[#id]]` link to no ticket |

The [page syntax](../../cli/page-syntax/#checker-rules) reference has an example of each mistake.
