---
title: Wiki links
description: "[[Links]] between pages and to tickets, by path or id."
sidebar:
  order: 2
---

A wiki link in double brackets points at a page or a ticket of the project. A link stays valid when a ticket's title changes, and the reader follows it with `enter` or a click.

```hacopa
The runner is in [[architecture/Check runner]], and alerts in [[architecture/Alerting|how alerts fire]].

Next up: [[#9]], then [[#10|the timeline]]. A bare #12 stays text.

A link to a page that is not there: [[Install guide]].
```

![Page links, ticket links and a broken link in the reader](../../../../../../assets/site/links.png)

## Links to pages

`[[path]]` links to the page at that path: its folders, then its name, as in `[[architecture/Check runner]]`. A top-level page's path is its name, as in `[[Changelog]]`. Paths match ignoring case.

A page in a folder is only ever found by its full path: `[[Check runner]]` does not find `architecture/Check runner`. Without a label, the link shows the path.

## Links to tickets

`[[#12]]` links to ticket 12, and shows its id followed by its current title. Leading zeros are allowed, so `[[#012]]` is ticket 12 too. A bare `#12` outside brackets is plain text.

## Labels

Text after a `|` is the link's label, shown in place of the path or the title: `[[architecture/Alerting|how alerts fire]]`, `[[#10|the timeline]]`.

## Broken links

A link to a page or a ticket that does not exist shows in red, and the reader lists it in the problems line above the page. Renaming or moving a page or a folder does not rewrite the links to it. The TUI tells you how many links a rename or move left pointing nowhere, and `hacopa page check` finds them; see [checking pages](../checking/).

A standard markdown link, `[text](target)`, is always a URL, never a page link.
