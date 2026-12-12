---
title: Callouts, tabs, details and columns
description: "The ::: blocks that arrange markdown: callouts, tabs, expanders and columns."
sidebar:
  order: 3
---

A `:::` block holds markdown and arranges it. It opens with `::: <name>` and the rest of that line, and closes with a bare `:::`. On the opening line, `key=value` pairs are attributes, and the words left over are the block's title. A value with spaces is quoted, as in `assignee="Ada L"`.

```hacopa
::: callout tone=warning Freeze
Only release blockers land after Friday.
:::
```

Blocks nest, up to 32 deep: a callout can hold a list, tabs can hold code, a column can hold a [ticket list](../live-blocks/). A `:::` line counts at an indent of up to three spaces, outside code; inside a block quote it is plain text. Any other name is an unknown block, shown as text and reported as a problem.

## Callouts

A callout is a note set apart with a coloured bar and an icon. `tone` is `note` (the default), `tip`, `warning` or `danger`; the title is optional, and a callout without one is titled by its tone.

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

`::: tabs` holds `::: tab` blocks, and shows one of them at a time; each tab's title is its label. A `tab` stands only inside `tabs`, and `tabs` holds nothing else. Neither takes attributes.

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

The first tab shows when the page opens. With the tab row focused (`tab` reaches it), `left` and `right` switch tabs; a click on a label does too.

![Tabs with the second tab shown](../../../../../../assets/site/tabs.png)

## Details

`::: details` is an expander: its title shows, and its content only when it is open. It starts closed, or open with `open=yes`. `enter`, `space` or a click on the title opens and closes it.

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

`::: columns` holds `::: column` blocks and draws them side by side, equally wide, one cell apart. When the page is too narrow for each column to get 24 cells, they stack one below the other instead. A `column` stands only inside `columns`; neither takes attributes.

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

The tab shown and the expanders opened last while the page stays on screen; they are not saved.
