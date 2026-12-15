---
title: Callouts, tabs, details and columns
description: "The ::: blocks that arrange markdown: callouts, tabs, expanders and columns."
sidebar:
  order: 3
---

Layout blocks wrap ordinary Markdown inside `:::` fences to organize dense documentation cleanly in the terminal. Open a block with `::: <name>`, optional `key=value` attributes, and any remaining words as the block's title; close it with a bare `:::`. Quote attribute values that contain spaces, like `assignee="Ada L"`.

```hacopa
::: callout tone=warning Freeze
Only release blockers land after Friday.
:::
```

Layout blocks can nest up to 32 levels deep—for example, a callout can contain lists, tabs can hold code blocks, and columns can sit next to [live ticket lists](../live-blocks/). Opening and closing `:::` lines may be indented up to three spaces outside code fences, while inside a block quote they are treated as plain text. Any unrecognized block name renders as plain text and is flagged as a problem.

## Callouts

Callouts highlight important notes with a coloured accent bar and icon. Set `tone` to `note` (the default), `tip`, `warning`, or `danger`. Titles are optional; when omitted, the callout uses its tone name as the heading.

```hacopa
::: callout Checks run from one host
A host that goes down looks like every check failing.
:::

::: callout tone=tip Working with agents
claude and codex pick up tickets through the hacopa CLI.
:::

::: callout tone=warning Freeze
Only release blockers land after Friday.
:::

::: callout tone=danger Data loss
`beacon reset` deletes every result.
:::
```

![Four callouts, one of each tone](../../../../../../assets/site/callouts.png)

## Tabs

Wrap two or more `::: tab <label>` blocks inside `::: tabs` to show alternative instructions—such as per-OS setup steps—one panel at a time. Each `tab` title becomes its tab label. Neither `tabs` nor `tab` accepts attributes, `tab` blocks are only valid directly inside `tabs`, and `tabs` cannot contain other content outside its tabs.

````hacopa
::: tabs
::: tab Linux
Install the systemd unit:

```sh
sudo beacon install --systemd
```
:::
::: tab macOS
Install the launchd agent:

```sh
beacon install --launchd
```
:::
::: tab Docker
```sh
docker run -d -v beacon:/data beacon/beacon
```
:::
:::
````

The first tab is active when the page opens. Move focus to the tab bar with `tab` and switch panels with `left` and `right`, or click any tab label directly.

![Tabs with the second tab shown](../../../../../../assets/site/tabs.png)

## Details

`::: details` creates a collapsible section that shows only its title until expanded. Sections start closed by default, or expanded when you add `open=yes`. Focus the header and press `enter` or `space`—or click it—to toggle it open and closed.

```hacopa
::: details Why SQLite
One file, no server, and a write lock that suits one runner.
:::

::: details How results are pruned open=yes
On start, the runner deletes results older than `retentionDays`.
:::
```

![A closed and an open expander](../../../../../../assets/site/details.png)

## Columns

Place `::: column` blocks inside `::: columns` to lay content out side by side in equal-width columns separated by a single cell gap. On narrower terminals where columns would shrink below 24 cells each, hacopa automatically stacks them vertically so text stays readable. Neither `columns` nor `column` accepts attributes, and `column` blocks are only valid directly inside `columns`.

```hacopa
::: columns
::: column
**Checks**

- HTTP and HTTPS
- TCP ports
- TLS expiry
:::
::: column
**Alerts**

- Email
- Slack webhooks
:::
:::
```

![Two columns of lists](../../../../../../assets/site/columns.png)

Which tab is active and which details sections are expanded stay in memory while you are viewing the page; they are not written back to disk.
