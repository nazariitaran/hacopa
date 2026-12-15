---
title: Comments and Inbox
description: "Inline comment threads on pages, ticket discussions, and the Inbox for agent handoffs."
---

Comments keep discussion attached to the work itself: anchored threads on doc pages for reviewing specs and designs, chronological comment lists on tickets for implementation notes, and an Inbox where coding agents flag items that need your attention.

## Threads on pages

A doc page supports inline comment threads anchored to a specific quote, so feedback stays right next to the passage it refers to.

In the TUI page reader, select the text you want to discuss — either by dragging with the mouse or by pressing `v` to enter keyboard selection mode, moving the caret with the arrow keys, and extending the selection with `shift+arrows`. Press `c` to open a new thread on that quote, write your comment, and post with `mod+s` (`cmd+s` or `ctrl+s`).

Once a page has threads, jump between them with `[` and `]`. While viewing a thread, press `r` to reply, `x` to resolve or reopen it, and `delete` or `backspace` to delete the thread. On archived pages, threads remain readable but cannot be modified.

Quotes match the rendered text rather than raw markdown markup, so `**config**` is quoted as `config`. If the same phrase appears more than once on a page, hacopa records which occurrence the thread belongs to. When the page is edited later, each thread follows its quoted text if it stays in place or moves elsewhere on the page. If the quoted text is removed, the thread falls back to a detached state (marked *Text removed*) instead of vanishing, and reattaches automatically if those words come back.

Agents can read, start, reply to, and resolve page threads with [`hacopa page-comment`](../../cli/page-comment/).

![A page with a comment thread open beside it](../../../../../assets/readme/comments.png)

## Comments on tickets

Tickets use a flat comment list ordered oldest first at the bottom of the ticket detail screen, without nested threads or resolved states. Press `c` on a ticket to add a comment (`mod+s` to post), or select a comment and press `delete` or `backspace` to remove it.

Comments you write in the TUI use your `name` user setting as the author; agents pass `--author` through the CLI.

Neither page comments nor ticket comments can be edited after posting. On a ticket, delete the comment and post a new one. On a page, deleting removes the entire thread rather than a single reply, so post a follow-up reply instead when you just want to clarify or correct a point.

## The Inbox

When a coding agent hits an open question, needs a decision, or wants you to review a spec or ticket, it flags its comment with `--inbox` through the CLI. The comment still lives on its page or ticket, and also appears in the **Inbox** tab (`shift+i`) newest first, with the unread count displayed on the tab itself.

Comments you write in the TUI never go to the Inbox — only comments flagged with `--inbox` from the CLI appear there, keeping the Inbox focused on things waiting for your input.

![The Inbox with three unread comments](../../../../../assets/readme/inbox.png)

Press `enter` on an Inbox item to jump straight to that ticket or page thread. Viewing a flagged ticket's detail or opening a flagged page thread automatically marks the item read. You can also mark items read (`r`) or unread (`u`) directly from the Inbox list. Only you mark items read or unread; agents can check [`hacopa inbox`](../../cli/inbox/) to see whether you have read what they flagged.
