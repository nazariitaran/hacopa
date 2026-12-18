---
title: Wiki links
description: "[[Links]] between pages and to tickets, by path or id."
sidebar:
  order: 2
---

Wiki links in double brackets connect pages to other pages and to tickets in the same project. Ticket links automatically stay up to date when a ticket's title changes, and pressing `enter` or clicking any link in the reader jumps straight to its target.

```hacopa
The runner is in [[architecture/Check runner]], and alerts in [[architecture/Alerting|how alerts fire]].

Next up: [[#9]], then [[#10|the timeline]]. A bare #12 stays text.

A link to a page that is not there: [[Install guide]].
```

![Page links, ticket links and a broken link in the reader](../../../../../../assets/site/links.png)

## Linking to pages

Write `[[path]]` using the page's folder path and name, such as `[[architecture/Check runner]]`. Top-level pages use just their name, such as `[[Changelog]]`. Matching ignores case.

Even though page names are unique across a project, nested pages always require their full path—`[[Check runner]]` will not resolve to `architecture/Check runner`. Requiring the full path keeps links self-documenting in raw Markdown and prevents surprises if folders are reorganized. Without a custom label, the reader displays the full path.

## Linking to tickets

Write `[[#12]]` to link to ticket 12. The reader displays the ticket ID followed by its current title. Leading zeros are accepted (`[[#012]]` links to ticket 12 as well), while a bare `#12` outside double brackets stays plain text.

## Custom labels

Add a pipe (`|`) to override the link text with your own label: `[[architecture/Alerting|how alerts fire]]` or `[[#10|the timeline]]`.

## Wiki links vs. standard Markdown links

Standard Markdown links like `[changelog](https://example.com/changelog)` are always treated as external URLs, never as internal page links. Always use `[[...]]` to link within a hacopa project. In the TUI, a web link (`http`, `https` or `mailto`) opens the way your terminal opens any link, such as with cmd-click, in terminals that support hyperlinks.

## Broken links

A wiki link pointing to a missing page or ticket renders in red and appears in the page's problems banner at the top of the reader. Because renaming or moving a page or folder does not automatically rewrite links that point to it, hacopa immediately reports how many links were broken by a rename or move. You can also scan your entire wiki for broken links at any time with `hacopa page check`, covered in [checking pages](../checking/).
