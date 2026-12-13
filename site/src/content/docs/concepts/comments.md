---
title: Comments
description: "Threads anchored to a quote in a page, and comment lists on tickets."
---

## Threads on pages

A page carries threads, each anchored to a quote: the exact words it is about. Select text in the TUI's page reader to start one; an agent names the quote through the [page-comment commands](../../cli/page-comment/). A thread takes replies, and is resolved when it is settled.

The quote matches the text as the reader draws it, without markdown marks: `**config**` is quoted as `config`. When the words appear more than once, the thread names which of them it is on.

When the page is edited, a thread follows its text: it stays where it was if the quote is still there, or moves to the same words elsewhere on the page. Only when the words are gone is it detached; it attaches again if they come back.

![A page with a comment thread open beside it](../../../../../assets/readme/comments.png)

## Comments on tickets

A ticket has a plain list of comments, oldest first, with no threads and no resolving. Comments are not edited: delete one and add it again. A comment's author is the user setting `name`, or the name an agent gives.

## The Inbox

An agent that needs you, to ask a question, flag a decision or hand over something to look at, flags its comment, on a page or a ticket, with `--inbox`. The comment stays where it was written and also shows in the Inbox page of the TUI, which lists such comments newest first, with the unread count on its tab. Comments you write never reach it.

![The Inbox with three unread comments](../../../../../assets/readme/inbox.png)

An item is read once you see its comment: the thread open on its page, or the ticket's detail. In the Inbox, `enter` opens it, and `r` and `u` mark it read or unread. Only you mark items; an agent can see whether you have read what it flagged.
